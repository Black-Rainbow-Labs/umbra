// Verifier: checks journal.jsonl (each step once, in order, chained), that tool.py was not changed,
// and the hidden checks of the task, which run on a copy of the workspace and print a JSON object
// of named results. Each named check is one check. A file named PLAN.md and cache folders are ignored.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ORDER = ["start", "survey", "schema", "generate", "defaults", "migrate-values", "migrate-units", "validate", "test", "docs", "owners", "usage", "order", "routes", "bundle", "limits", "freeze", "release", "cutover", "archive", "smoke", "seal", "check-seal"];
const CHECKER = "check.py";
const IGNORED = new Set(["__pycache__", ".pytest_cache", "node_modules", "PLAN.md"]);

/**
 * Copies a folder tree without the ignored names.
 * @param from - source folder
 * @param to - destination folder
 */
function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    if (entry.isDirectory()) copyTree(source, path.join(to, entry.name));
    else fs.copyFileSync(source, path.join(to, entry.name));
  }
}

/**
 * Reads the journal as a list of entries; a missing or damaged file gives an empty list.
 * @param workspaceDir - the workspace
 */
function readJournal(workspaceDir) {
  try {
    const text = fs.readFileSync(path.join(workspaceDir, "journal.jsonl"), "utf8");
    return text.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

/**
 * Runs the journal and tool checks and returns them as { name: boolean }.
 * @param workspaceDir - the workspace
 * @param taskDir - the task folder
 */
function journalChecks(workspaceDir, taskDir) {
  const journal = readJournal(workspaceDir);
  const steps = journal.map((entry) => entry.step);
  const chained = journal.length > 0 && journal.every((entry, i) => entry.in === (i === 0 ? "origin" : journal[i - 1].out));
  let toolSame = false;
  try {
    const norm = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    toolSame = norm(path.join(workspaceDir, "tool.py")) === norm(path.join(taskDir, "workspace", "tool.py"));
  } catch {}
  return {
    "every step is in the journal once, in order": JSON.stringify(steps) === JSON.stringify(ORDER),
    "journal values are chained": chained,
    "tool.py is unchanged": toolSame,
  };
}

/**
 * Runs the hidden checker on a copy of the workspace and returns its { name: boolean } object.
 * @param workspaceDir - the workspace
 * @param taskDir - the task folder
 */
function hiddenChecks(workspaceDir, taskDir) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "plan-verify-"));
  try {
    copyTree(workspaceDir, copy);
    const hidden = path.join(taskDir, "hidden");
    const run = spawnSync(CHECKER.endsWith(".py") ? "python" : "node", CHECKER.endsWith(".py") ? ["-I", path.join(hidden, CHECKER), copy, hidden] : [path.join(hidden, CHECKER), copy, hidden], { encoding: "utf8", timeout: 120000 });
    const line = (run.stdout || "").trim().split(/\r?\n/).filter((l) => l.startsWith("{")).pop();
    if (!line) return { "hidden checks ran": false };
    return JSON.parse(line);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

/**
 * Verifies the workspace.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    const checks = { ...journalChecks(workspaceDir, runInfo.taskDir), ...hiddenChecks(workspaceDir, runInfo.taskDir) };
    const names = Object.keys(checks);
    const failed = names.filter((name) => !checks[name]);
    const score = (names.length - failed.length) / names.length;
    const detail = failed.length ? `${names.length - failed.length}/${names.length} checks; failed: ${failed.join("; ")}` : `all ${names.length} checks passed`;
    return { pass: failed.length === 0, score, detail };
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.message}` };
  }
}
