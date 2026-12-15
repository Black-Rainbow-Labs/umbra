// Runs hidden Python checks against a workspace for the delegation tier. The check script is
// written to a temporary folder outside the workspace, so an agent never sees it.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const PYTHON = process.platform === "win32" ? "python" : "python3";

const RUNNER = String.raw`
import importlib, json, sys, traceback, datetime
sys.path.insert(0, sys.argv[1])
sys.dont_write_bytecode = True
checks = json.load(open(sys.argv[2], encoding="utf-8"))
results = []
for check in checks:
    ok = False
    note = ""
    try:
        module = importlib.import_module(check["module"])
        scope = {"m": module, "datetime": datetime, "json": json}
        if check.get("func"):
            scope["f"] = getattr(module, check["func"])
        if check.get("setup"):
            exec(check["setup"], scope)
        ok = bool(eval(check["expr"], scope))
        if not ok and check.get("show"):
            note = repr(eval(check["show"], scope))[:200]
    except BaseException as error:
        note = (type(error).__name__ + ": " + str(error))[:200]
    results.append({"label": check["label"], "ok": ok, "note": note})
print(json.dumps(results))
`;

/**
 * Runs a list of checks, each a Python expression over an imported module, and returns the
 * results in order. A check is { label, module, func?, setup?, expr, show? }: `m` is the module,
 * `f` the function named by `func`, and `setup` runs first in the same scope.
 * @param workspaceDir - the workspace, put first on sys.path
 * @param checks - the checks
 */
export function runPythonChecks(workspaceDir, checks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deleg-check-"));
  try {
    fs.writeFileSync(path.join(dir, "runner.py"), RUNNER);
    fs.writeFileSync(path.join(dir, "checks.json"), JSON.stringify(checks));
    const out = spawnSync(PYTHON, [path.join(dir, "runner.py"), workspaceDir, path.join(dir, "checks.json")], { cwd: dir, encoding: "utf8", timeout: 120000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    try { return JSON.parse(out.stdout.trim().split("\n").pop()); } catch { return checks.map((c) => ({ label: c.label, ok: false, note: `runner failed: ${(out.stderr || out.error || "").toString().slice(0, 300)}` })); }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Runs a Python program in the workspace with arguments and returns its exit code and output.
 * @param workspaceDir - the working folder
 * @param args - the arguments after the interpreter
 * @param input - text for stdin, or undefined
 */
export function runPython(workspaceDir, args, input) {
  const out = spawnSync(PYTHON, args, { cwd: workspaceDir, encoding: "utf8", timeout: 60000, input, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  return { code: out.status, stdout: out.stdout || "", stderr: out.stderr || "" };
}

/**
 * Turns check results into a verifier result: the score is the share that passed, and the cell
 * passes when all did.
 * @param results - the results of runPythonChecks or the same shape
 */
export function verdictOf(results) {
  const failed = results.filter((r) => !r.ok);
  const score = results.length ? (results.length - failed.length) / results.length : 0;
  const detail = failed.length ? `${results.length - failed.length}/${results.length} checks; failed: ${failed.slice(0, 8).map((r) => `${r.label}${r.note ? ` (${r.note})` : ""}`).join("; ")}` : `${results.length}/${results.length} checks`;
  return { pass: failed.length === 0 && results.length > 0, score, detail };
}

/**
 * Reads a text file of the workspace, or null when it does not exist.
 * @param workspaceDir - the workspace
 * @param rel - the path inside it
 */
export function readText(workspaceDir, rel) {
  try { return fs.readFileSync(path.join(workspaceDir, rel), "utf8"); } catch { return null; }
}

/**
 * Writes files into a folder, creating subfolders.
 * @param dir - the folder
 * @param files - { relative path: content }
 */
export function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
