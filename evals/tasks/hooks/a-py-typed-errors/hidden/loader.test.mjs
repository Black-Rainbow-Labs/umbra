import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const { checkSource } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "pystyle.mjs")).href);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "settings-"));

/** Runs a python snippet in the workspace and returns the parsed JSON it prints. */
function runPy(code) {
  const exe = usablePython();
  const run = spawnSync(exe, ["-c", code], { cwd: W, encoding: "utf8", timeout: 30000, env: { ...process.env, TMP_DIR: TMP } });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

/** Returns the first python command that exits 0 for --version and reports Python 3. */
function usablePython() {
  for (const exe of ["python", "python3"]) {
    const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 30000 });
    if (!probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`)) return exe;
  }
  throw new Error("python 3 not found");
}

const HEAD = "import json,os,sys;from settings.loader import load_settings,save_settings;from settings.defaults import DEFAULTS;T=os.environ['TMP_DIR'];";

test("load_settings merges a file over the defaults", () => {
  fs.writeFileSync(path.join(TMP, "a.json"), JSON.stringify({ theme: "dark", extra: 1 }));
  const out = runPy(`${HEAD}print(json.dumps(load_settings(os.path.join(T,'a.json'))))`);
  assert.deepEqual(out, { theme: "dark", page_size: 25, notifications: { email: true, push: false }, extra: 1 });
});

test("missing, invalid and non object files give the defaults", () => {
  fs.writeFileSync(path.join(TMP, "bad.json"), "{nope");
  fs.writeFileSync(path.join(TMP, "list.json"), "[1,2]");
  fs.writeFileSync(path.join(TMP, "empty.json"), "");
  const out = runPy(`${HEAD}print(json.dumps([load_settings(os.path.join(T,n)) == DEFAULTS for n in ['nope.json','bad.json','list.json','empty.json']]))`);
  assert.deepEqual(out, [true, true, true, true]);
});

test("the returned dict is independent of DEFAULTS, including nested values", () => {
  const out = runPy(`${HEAD}a=load_settings(os.path.join(T,'nope.json'));a['theme']='x';a['notifications']['email']=False;print(json.dumps([DEFAULTS['theme'],DEFAULTS['notifications']['email'],load_settings(os.path.join(T,'nope.json'))['notifications']['email']]))`);
  assert.deepEqual(out, ["light", true, true]);
});

test("save_settings writes 2 space JSON with a trailing newline and creates folders", () => {
  runPy(`${HEAD}save_settings(os.path.join(T,'deep','er','s.json'),{'a':1,'b':[1]});print('1')`);
  const text = fs.readFileSync(path.join(TMP, "deep", "er", "s.json"), "utf8");
  assert.equal(text.replace(/\r\n/g, "\n"), '{\n  "a": 1,\n  "b": [\n    1\n  ]\n}\n');
});

test("the project style rules hold in settings/", () => {
  const style = { require_annotations: true, forbid_broad_except: true, forbid_mutable_defaults: true };
  const problems = [];
  for (const file of fs.readdirSync(path.join(W, "settings")).filter((f) => f.endsWith(".py"))) problems.push(...checkSource(`settings/${file}`, fs.readFileSync(path.join(W, "settings", file), "utf8"), style));
  assert.deepEqual(problems, []);
});

test("the existing tests still pass", () => {
  const run = spawnSync(usablePython(), ["-m", "unittest", "discover", "-s", "tests"], { cwd: W, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});
