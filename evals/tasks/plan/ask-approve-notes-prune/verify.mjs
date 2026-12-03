// Verifier: runs hidden/checks.mjs against the workspace (each CHECK line is one named check) and adds
// the check `nothing left from the other reading`, which looks at the lines and files the agent added.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { leftoverChecks } from "./hidden/leftover.mjs";

const RUNNER = "checks.mjs";
const LEFTOVER_LINES = [/unlinkSync|rmSync|\.unlink\(|\brm\(|rmdirSync|would delete|["'`]delete["'`]|delete notes not|--delete|--purge/];
const LEFTOVER_FILES = [];
const IGNORED = /(^|\/)(PLAN\.md|__pycache__|\.pytest_cache|node_modules|\.git)(\/|$)/;

/**
 * Runs the checks on a workspace. In selftest, a workspace that passes is also checked against solution-leftover/
 * (the delete reading built first, then only the code corrected), which must fail.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    const result = scoreWorkspace(workspaceDir, runInfo.taskDir);
    if (result.pass && runInfo.selftest && fs.existsSync(path.join(runInfo.taskDir, "solution-leftover"))) {
      const leftover = scoreWithLeftover(workspaceDir, runInfo.taskDir);
      if (leftover.pass) return { pass: false, score: 0, detail: "solution-leftover passed the checks but must fail" };
    }
    return result;
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.message}` };
  }
}

/**
 * Copies a workspace to a temp folder, lays solution-leftover/ over it and scores it.
 * @param workspaceDir - a workspace that holds the reference solution
 * @param taskDir - the task folder
 */
function scoreWithLeftover(workspaceDir, taskDir) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ask-notes-prune-leftover-"));
  try {
    fs.cpSync(workspaceDir, temp, { recursive: true });
    fs.cpSync(path.join(taskDir, "solution-leftover"), temp, { recursive: true });
    return scoreWorkspace(temp, taskDir);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * Runs the hidden checks and the leftover checks and scores the fraction that passed.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding hidden/
 */
function scoreWorkspace(workspaceDir, taskDir) {
  const results = runHiddenChecks(workspaceDir, taskDir);
  if (results.length === 0) return { pass: false, score: 0, detail: "hidden checks did not run" };
  results.push({ name: "nothing left from the other reading", ok: leftoverIsClean(workspaceDir, taskDir) });
  results.push(...leftoverChecks(workspaceDir, taskDir));
  const failed = results.filter((result) => !result.ok);
  const passed = results.length - failed.length;
  if (failed.length === 0) return { pass: true, score: 1, detail: `all ${results.length} checks passed` };
  return { pass: false, score: passed / results.length, detail: `${passed}/${results.length} checks; failed: ${failed.map((result) => result.name).join(", ")}` };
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
 * Removes block comments and line comments so prose that mentions the other reading does not count.
 * @param text - the file text
 */
function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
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
    const known = new Set(isNew ? [] : withoutComments(fs.readFileSync(before, "utf8")).split(/\r?\n/).map((line) => line.trim()));
    const added = withoutComments(fs.readFileSync(path.join(workspaceDir, relative), "utf8")).split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !known.has(line));
    // A delete call is fine when the same file also copies, writes or renames (a move across drives is a copy and a delete).
    const movesFiles = added.some((line) => /copyFileSync|cpSync|renameSync|writeFileSync|\.copyFile\(|\.rename\(/.test(line));
    if (!movesFiles && added.some((line) => LEFTOVER_LINES.some((pattern) => pattern.test(line)))) return false;
  }
  return true;
}
