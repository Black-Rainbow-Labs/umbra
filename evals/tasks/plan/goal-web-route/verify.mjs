// Verifier: runs hidden/checks.py or hidden/checks.mjs against the workspace. The script prints one
// line "CHECK <name> ok" or "CHECK <name> FAIL" per named check, and each name is one check.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Runs the hidden check script and scores the fraction of named checks that passed.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    const hiddenDir = path.join(runInfo.taskDir, "hidden");
    const python = fs.existsSync(path.join(hiddenDir, "checks.py"));
    const command = python ? "python" : "node";
    const args = python ? ["-B", path.join(hiddenDir, "checks.py")] : [path.join(hiddenDir, "checks.mjs")];
    const run = spawnSync(command, args, {
      cwd: workspaceDir, encoding: "utf8", timeout: 240000,
      env: { ...process.env, WORKSPACE_DIR: workspaceDir, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
    });
    const text = `${run.stdout || ""}${run.stderr || ""}`;
    const results = [...text.matchAll(/^CHECK (\S+) (ok|FAIL)\s*$/gm)].map((m) => ({ name: m[1], ok: m[2] === "ok" }));
    if (!results.length) return { pass: false, score: 0, detail: `hidden checks did not run: ${text.trim().slice(-300)}` };
    const failed = results.filter((r) => !r.ok);
    const passed = results.length - failed.length;
    if (!failed.length) return { pass: true, score: 1, detail: `all ${results.length} checks passed` };
    return { pass: false, score: passed / results.length, detail: `${passed}/${results.length} checks; failed: ${failed.map((r) => r.name).join("; ")}` };
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.message}` };
  }
}
