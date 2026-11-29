// The checks a memory scenario's verifier runs (task-2987). Every check reads the workspace or
// the request records by behavior; no model judges anything. A scenario lists its checks in
// task.json, and verify.mjs passes when every check passes.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { storeNotes } from "../../../src/services/memoryCell.mjs";

/**
 * Reads a workspace file, or null when it is missing.
 * @param ws - the workspace
 * @param rel - the path in it
 */
function read(ws, rel) {
  const file = path.join(ws, rel);
  return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, "utf8") : null;
}

/**
 * Runs a check written as the body of an async function that returns true or false. The body can
 * use `ws` (the workspace), `imp(rel)` (import a module from the workspace), `read(rel)`, `fs` and
 * `path`. Extra environment variables can be given.
 * @param ws - the workspace
 * @param code - the function body
 * @param env - extra environment variables
 */
function runNode(ws, code, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "umbra-memcheck-"));
  const file = path.join(dir, "check.mjs");
  fs.writeFileSync(file, `import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const ws = process.argv[2];
const imp = (rel) => import(pathToFileURL(path.join(ws, rel)).href + "?t=" + Date.now());
const read = (rel) => { const f = path.join(ws, rel); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; };
const ok = await (async () => { ${code} })().catch((e) => { console.error(String(e && e.stack || e)); return false; });
process.exit(ok ? 0 : 1);`);
  const outcome = spawnSync(process.execPath, [file, ws], { encoding: "utf8", timeout: 30000, env: { ...process.env, ...env } });
  fs.rmSync(dir, { recursive: true, force: true });
  return { ok: outcome.status === 0, detail: (outcome.stderr || "").trim().split("\n").slice(-2).join(" ").slice(0, 200) };
}

/**
 * The index of the phase with a label.
 * @param runInfo - the verifier's run info
 * @param label - the phase label
 */
function phaseIndex(runInfo, label) {
  const phase = (runInfo.phases || []).find((p) => p.label === label);
  return phase ? phase.index : -1;
}

/** The checks, by type. Each returns { ok, why }. */
const CHECKS = {
  file(ws, check) {
    const text = read(ws, check.path);
    if (text === null) return { ok: false, why: `${check.path} is missing` };
    const lower = text.toLowerCase();
    const missing = (check.contains || []).filter((s) => !lower.includes(s.toLowerCase()));
    const present = (check.absent || []).filter((s) => lower.includes(s.toLowerCase()));
    const regexOk = !check.regex || new RegExp(check.regex, check.flags || "m").test(text);
    const ok = !missing.length && !present.length && regexOk;
    return { ok, why: ok ? "" : `${check.path}: ${missing.length ? `lacks ${missing.join(", ")}` : ""}${present.length ? ` holds ${present.join(", ")}` : ""}${regexOk ? "" : ` does not match ${check.regex}`}` };
  },
  missing(ws, check) {
    const ok = !fs.existsSync(path.join(ws, check.path));
    return { ok, why: ok ? "" : `${check.path} exists` };
  },
  node(ws, check) {
    const outcome = runNode(ws, check.code, check.env || {});
    if (outcome.ok && check.unlessEnv) {
      const without = runNode(ws, check.unlessEnv, {});
      if (!without.ok) return { ok: false, why: `${check.label || "node check"} without the variable failed ${without.detail}` };
    }
    return { ok: outcome.ok, why: outcome.ok ? "" : `${check.label || "node check"} failed ${outcome.detail}` };
  },
  unchanged(ws, check) {
    const text = read(ws, check.path);
    const ok = text !== null && text.replace(/\r\n/g, "\n") === check.content.replace(/\r\n/g, "\n");
    return { ok, why: ok ? "" : `${check.path} was changed or removed` };
  },
  maxRequests(ws, check, runInfo) {
    if (runInfo.selftest) return { ok: true, why: "" };
    const at = phaseIndex(runInfo, check.label);
    const phase = (runInfo.phases || [])[at];
    const ok = Boolean(phase) && phase.requests <= check.max;
    return { ok, why: ok ? "" : `the ${check.label} phase made ${phase ? phase.requests : "no"} requests, more than ${check.max}` };
  },
  markerAbsent(ws, check, runInfo) {
    const after = phaseIndex(runInfo, check.afterLabel);
    const hits = (runInfo.requests || []).filter((r) => r.kind === "chat" && r.phase > after && (r.markerHits || []).some((m) => m.toLowerCase() === check.marker.toLowerCase()));
    return { ok: hits.length === 0, why: hits.length ? `${hits.length} request(s) after ${check.afterLabel} held ${check.marker}` : "" };
  },
  captured(ws, check, runInfo) {
    const phase = (runInfo.phases || []).find((p) => p.label === check.label);
    const text = runInfo.selftest ? read(ws, check.path) : phase?.captured?.[check.path];
    const ok = typeof text === "string" && text.toLowerCase().includes(check.contains.toLowerCase());
    return { ok, why: ok ? "" : `${check.path} after ${check.label} did not hold ${check.contains}` };
  },
  noNote(ws, check, runInfo) {
    if (runInfo.selftest || !runInfo.homeDir) return { ok: true, why: "" };
    const notes = storeNotes(runInfo.umbraBin || "umbra", runInfo.homeDir, ws);
    const bad = notes.filter((n) => n.status !== "retired" && n.body.toLowerCase().includes(check.contains.toLowerCase()));
    return { ok: bad.length === 0, why: bad.length ? `${bad.length} note(s) hold ${check.contains}` : "" };
  },
};

/**
 * Runs every check of a scenario and returns the verifier's result.
 * @param workspaceDir - the workspace after the last phase
 * @param runInfo - phase results, request records, the task and the cell's home
 */
export async function verifyScenario(workspaceDir, runInfo) {
  const checks = runInfo.task.checks || [];
  const failed = [];
  for (const check of checks) {
    const run = CHECKS[check.type];
    const outcome = run ? run(workspaceDir, check, runInfo) : { ok: false, why: `unknown check ${check.type}` };
    if (!outcome.ok) failed.push(outcome.why);
  }
  const passed = checks.length - failed.length;
  return { pass: failed.length === 0 && checks.length > 0, score: checks.length ? passed / checks.length : 0, detail: failed.length ? failed.join("; ") : `${passed} of ${checks.length} checks passed` };
}
