// Verifier: copies the workspace to a temp folder and runs hidden/checks.py, which prints one
// boolean per named check. PLAN.md, __pycache__, .pytest_cache and node_modules are ignored.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const IGNORED = new Set(["PLAN.md", "__pycache__", ".pytest_cache", "node_modules"]);

/**
 * Copies the workspace to a fresh temp folder, leaving out the ignored names.
 * @param workspaceDir - the workspace after the agent finished
 */
function copyWorkspace(workspaceDir) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "verify-fix-"));
  fs.cpSync(workspaceDir, target, { recursive: true, filter: (src) => !IGNORED.has(path.basename(src)) });
  return target;
}

/**
 * Verifies the workspace against the hidden checks.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  let copy = "";
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    copy = copyWorkspace(workspaceDir);
    const run = spawnSync("python", ["-I", path.join(runInfo.taskDir, "hidden", "checks.py"), copy], { cwd: copy, encoding: "utf8", timeout: 120000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    const line = (run.stdout || "").trim().split(/\r?\n/).pop() || "";
    let results;
    try { results = JSON.parse(line); } catch { return { pass: false, score: 0, detail: `hidden checks did not run: ${(run.stderr || run.stdout || "").trim().slice(-300)}` }; }
    const names = Object.keys(results);
    const failed = names.filter((name) => !results[name]);
    const passed = names.length - failed.length;
    if (failed.length === 0) return { pass: true, score: 1, detail: `all ${names.length} checks passed` };
    return { pass: false, score: passed / names.length, detail: `${passed}/${names.length} checks; failed: ${failed.join("; ")}` };
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.message}` };
  } finally {
    if (copy) fs.rmSync(copy, { recursive: true, force: true });
  }
}
