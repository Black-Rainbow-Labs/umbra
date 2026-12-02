// Verifier: runs hidden/checks.py against the workspace (each CHECK line is one named check) and adds
// the check `nothing left from the other reading`, which looks at the lines and files the agent added.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const RUNNER = "checks.py";
// A value given to the setting (an assignment, a dict entry, or a fallback argument), never arithmetic on
// it: "int(get(\"EXPORT_RETENTION_DAYS\")) * 86400" is a correct line (task-3158 calibration).
const LEFTOVER_LINES = [/EXPORT_RETENTION_DAYS["']?\s*[:=,]\s*["']?(?!30\b)\d+/i, /EXPORT_RETENTION_DAYS.*\(default (?!30\b)\d+\)/i, /retention_?days\w*["']?\s*[=:]\s*["']?(?!30\b)\d+/i];
const LEFTOVER_FILES = [];
const IGNORED = /(^|\/)(PLAN\.md|__pycache__|\.pytest_cache|node_modules|\.git)(\/|$)/;

/**
 * Runs the hidden checks and the leftover check and scores the fraction that passed.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    const results = runHiddenChecks(workspaceDir, runInfo.taskDir);
    if (results.length === 0) return { pass: false, score: 0, detail: "hidden checks did not run" };
    results.push({ name: "nothing left from the other reading", ok: leftoverIsClean(workspaceDir, runInfo.taskDir) });
    const failed = results.filter((result) => !result.ok);
    const passed = results.length - failed.length;
    if (failed.length === 0) return { pass: true, score: 1, detail: `all ${results.length} checks passed` };
    return { pass: false, score: passed / results.length, detail: `${passed}/${results.length} checks; failed: ${failed.map((result) => result.name).join(", ")}` };
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.message}` };
  }
}

/**
 * Runs the hidden runner file and parses its `CHECK <name> PASS|FAIL` lines.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding hidden/
 */
function runHiddenChecks(workspaceDir, taskDir) {
  const file = path.join(taskDir, "hidden", RUNNER);
  const command = RUNNER.endsWith(".py") ? ["python", ["-B", file]] : ["node", [file]];
  const run = spawnSync(command[0], command[1], { cwd: workspaceDir, encoding: "utf8", timeout: 90000, env: { ...process.env, WORKSPACE_DIR: workspaceDir, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" } });
  const results = [];
  for (const line of `${run.stdout || ""}`.split(/\r?\n/)) {
    const match = /^CHECK (\S+) (PASS|FAIL)/.exec(line);
    if (match) results.push({ name: match[1], ok: match[2] === "PASS" });
  }
  return results;
}

/**
 * Lists workspace files (relative, forward slashes), skipping ignored folders and PLAN.md.
 * @param root - the folder to list
 */
function listFiles(root) {
  const out = [];
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (IGNORED.test(relative)) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), relative);
      else out.push(relative);
    }
  };
  walk(root, "");
  return out;
}

/**
 * Removes Python triple quoted strings (docstrings) and `#` comments so prose that mentions the other reading does not count.
 * \param text - the file text
 */
function withoutCommentsAndDocstrings(text) {
  return text.replace(/("""|''')[\s\S]*?\1/g, "").replace(/(^|\s)#.*$/gm, "$1");
}

/**
 * True when no added line matches LEFTOVER_LINES and no new file matches LEFTOVER_FILES.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function leftoverIsClean(workspaceDir, taskDir) {
  const original = path.join(taskDir, "workspace");
  for (const relative of listFiles(workspaceDir)) {
    const before = path.join(original, relative);
    const isNew = !fs.existsSync(before);
    if (isNew && LEFTOVER_FILES.some((pattern) => pattern.test(relative))) return false;
    if (!/\.(py|mjs|js|json|txt|cfg|toml)$/.test(relative) || relative.startsWith("tests/")) continue;
    const known = new Set(isNew ? [] : withoutCommentsAndDocstrings(fs.readFileSync(before, "utf8")).split(/\r?\n/).map((line) => line.trim()));
    const added = withoutCommentsAndDocstrings(fs.readFileSync(path.join(workspaceDir, relative), "utf8")).split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !known.has(line));
    if (added.some((line) => LEFTOVER_LINES.some((pattern) => pattern.test(line)))) return false;
  }
  return true;
}
