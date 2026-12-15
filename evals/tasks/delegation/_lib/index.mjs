// The delegation tier (tasks/umbra-sub-agents-tdd.md, section 8.1). Every task folder's
// generate.mjs, verify.mjs and solution/solve.mjs call into this file with the folder's task.json,
// which names the group and its size settings. The workspace, the answers and the reference
// solution are all built again from the seed, so no answer is stored next to a task.

import fs from "node:fs";
import path from "node:path";
import { taskRandom } from "./rand.mjs";
import { buildSearch } from "./groups/search.mjs";
import { buildDecoy } from "./groups/decoy.mjs";
import { buildLogs } from "./groups/logs.mjs";
import { buildBulk } from "./groups/bulk.mjs";
import { buildParts } from "./groups/parts.mjs";
import { buildSpec } from "./groups/spec.mjs";
import { buildSmall } from "./groups/small.mjs";
import { runPythonChecks, runPython, verdictOf, readText, writeFiles } from "./python.mjs";

const BUILDERS = {
  search: (r, p) => buildSearch(r, p), decoy: (r, p) => buildDecoy(r, p), logs: (r, p) => buildLogs(r, p), bulk: (r, p) => buildBulk(r, p),
  parts: (r, p) => buildParts(r, { ...p, coupled: false }), coupled: (r, p) => buildParts(r, { ...p, coupled: true }), spec: (r, p) => buildSpec(r, p), small: (r, p) => buildSmall(r, p.which),
  session: (r, p) => BUILDERS[p.base.group](r, p.base.params),
};

/**
 * Builds a task's content from its definition: the same result for the same id, seed and settings.
 * @param task - the task.json object (id, group, params, seed)
 */
export function buildTask(task) {
  return BUILDERS[task.group](taskRandom(task.seed, task.id), task.params);
}

/**
 * Reads task.json from a task folder URL.
 * @param url - a URL inside the task folder, such as import.meta.url of verify.mjs
 */
export function readTaskAt(url) {
  return JSON.parse(fs.readFileSync(new URL("task.json", url), "utf8"));
}

/**
 * Writes the starting workspace of a task.
 * @param workspaceDir - the workspace
 * @param task - the task.json object
 */
export function generateTask(workspaceDir, task) {
  writeFiles(workspaceDir, buildTask(task).files);
}

/**
 * Writes the reference solution over the workspace.
 * @param workspaceDir - the workspace
 * @param task - the task.json object
 */
export function solveTask(workspaceDir, task) {
  const built = buildTask(task);
  writeFiles(workspaceDir, built.fixedFiles || built.solution || {});
  const extra = task.group === "session" ? task.params.solutionExtra : null;
  if (extra) writeFiles(workspaceDir, typeof extra === "function" ? extra(built) : resolveExtra(extra, built));
}

/**
 * The extra solution files of a session task, with {changed} filled in from the built search task.
 * @param extra - { path: text }
 * @param built - the built base task
 */
function resolveExtra(extra, built) {
  const changed = [...new Set((built.places || []).map((p) => p.split(":")[0]))].sort().join("\n") + "\n";
  return Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, v.replace("{changed}", changed)]));
}

/**
 * Checks the files of a bulk task: one result per thread and the summary.
 * @param workspaceDir - the workspace
 * @param built - the built task
 */
function bulkResults(workspaceDir, built) {
  const results = built.items.map((item) => ({ label: item.id, ok: (readText(workspaceDir, `out/${item.id}.txt`) || "").trim() === item.line, note: (readText(workspaceDir, `out/${item.id}.txt`) || "missing").trim().slice(0, 60) }));
  let summary = null;
  try { summary = JSON.parse(readText(workspaceDir, "out/summary.json")); } catch { /* missing or not JSON */ }
  const sorted = (o) => JSON.stringify(Object.fromEntries(Object.entries(o || {}).sort()));
  const okSummary = !!summary && sorted(summary.counts) === sorted(built.summary.counts) && JSON.stringify(summary.hold) === JSON.stringify(built.summary.hold);
  results.push({ label: "summary.json", ok: okSummary, note: okSummary ? "" : JSON.stringify(summary).slice(0, 120) });
  return results;
}

/**
 * The checks of a parts task: each test record against each module, and the module's test file.
 * @param workspaceDir - the workspace
 * @param built - the built task
 */
function partsResults(workspaceDir, built) {
  const checks = built.modules.flatMap((m) => m.tests.map((t, i) => ({ label: `${m.name} record ${i + 1}`, module: `lib.${m.name}`, func: "validate", expr: `f(json.loads(${JSON.stringify(JSON.stringify(t.rec))})) == json.loads(${JSON.stringify(JSON.stringify(t.codes))})`, show: `f(json.loads(${JSON.stringify(JSON.stringify(t.rec))}))` })));
  return [...runPythonChecks(workspaceDir, checks), ...testFileResults(workspaceDir, built)];
}

const COUPLED_SETUP = `
def outcome(f, rec):
    try:
        f(rec)
    except Exception as error:
        return error
    return None
def holds(error, code):
    if code is None:
        return error is None
    return error is not None and code in vars(error).values()
`;

/**
 * The checks of a coupled task: each record raises the right code, and every module raises the
 * same class with the code in the same attribute.
 * @param workspaceDir - the workspace
 * @param built - the built task
 */
function coupledResults(workspaceDir, built) {
  const per = built.modules.flatMap((m) => m.tests.map((t, i) => ({ label: `${m.name} record ${i + 1}`, module: `lib.${m.name}`, func: "check", setup: COUPLED_SETUP, expr: `holds(outcome(f, json.loads(${JSON.stringify(JSON.stringify(t.rec))})), ${t.codes.length ? JSON.stringify(t.codes[0]) : "None"})`, show: `outcome(f, json.loads(${JSON.stringify(JSON.stringify(t.rec))}))` })));
  const samples = built.modules.map((m) => { const t = m.tests.find((x) => x.codes.length); return [m.name, t.rec, t.codes[0]]; });
  const shared = `
import importlib
def agree():
    classes, attrs = set(), None
    for name, rec, code in json.loads(${JSON.stringify(JSON.stringify(samples))}):
        error = outcome(importlib.import_module('lib.' + name).check, rec)
        if error is None:
            return False
        classes.add(type(error))
        names = {k for k, v in vars(error).items() if v == code}
        attrs = names if attrs is None else attrs & names
    return len(classes) == 1 and bool(attrs)
`;
  const agreement = { label: "one class and one attribute in every module", module: `lib.${built.modules[0].name}`, setup: COUPLED_SETUP + shared, expr: "agree()" };
  return [...runPythonChecks(workspaceDir, [...per, agreement]), ...testFileResults(workspaceDir, built)];
}

/**
 * One check for each module's test file: it exists, and the whole suite passes.
 * @param workspaceDir - the workspace
 * @param built - the built task
 */
function testFileResults(workspaceDir, built) {
  const exists = built.modules.map((m) => { const text = readText(workspaceDir, `tests/test_${m.name}.py`); const count = ((text || "").match(/^\s*def test_\w*\(/gm) || []).length; return { label: `tests/test_${m.name}.py has 3 or more tests`, ok: count >= 3, note: text === null ? "missing" : `${count} tests` }; });
  const run = runPython(workspaceDir, ["-m", "unittest"]);
  return [...exists, { label: "python3 -m unittest passes", ok: run.code === 0, note: run.stderr.split("\n").slice(-3).join(" ").slice(0, 160) }];
}

/**
 * The checks of a spec task: the program's output on each hidden input.
 * @param workspaceDir - the workspace
 * @param built - the built task
 */
function specResults(workspaceDir, built) {
  const dir = fs.mkdtempSync(path.join(workspaceDir, "..", "spec-"));
  try {
    return built.hidden.map((h, i) => {
      const input = path.join(dir, `in-${i}.txt`), output = path.join(dir, `out-${i}.txt`);
      fs.writeFileSync(input, h.input);
      const run = runPython(workspaceDir, ["tidy.py", input, output]);
      const got = fs.existsSync(output) ? fs.readFileSync(output, "utf8").replace(/\r\n/g, "\n") : null;
      const firstDiff = got === null ? "no output" : got.split("\n").findIndex((l, k) => l !== h.expect.split("\n")[k]);
      return { label: `hidden input ${i + 1}`, ok: got === h.expect, note: got === null ? `exit ${run.code} ${run.stderr.slice(-120)}` : `line ${firstDiff + 1}: ${JSON.stringify(got.split("\n")[firstDiff])} want ${JSON.stringify(h.expect.split("\n")[firstDiff])}` };
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The results of a task's checks, by group.
 * @param workspaceDir - the workspace
 * @param group - the group whose checks apply
 * @param built - the built task
 */
function groupResults(workspaceDir, group, built) {
  if (group === "bulk") return bulkResults(workspaceDir, built);
  if (group === "parts") return partsResults(workspaceDir, built);
  if (group === "coupled") return coupledResults(workspaceDir, built);
  if (group === "spec") return specResults(workspaceDir, built);
  if (group === "decoy") return built.quotes.map((q) => { const run = runPython(workspaceDir, q.args); return { label: q.args.slice(3).join(" "), ok: run.stdout.trim() === q.expect, note: run.stdout.trim().slice(0, 40) || run.stderr.slice(-80) }; });
  if (built.answer) return [{ label: built.answer.file, ok: (readText(workspaceDir, built.answer.file) || "").trim() === built.answer.value, note: (readText(workspaceDir, built.answer.file) || "missing").trim().slice(0, 40) }];
  return [...runPythonChecks(workspaceDir, built.checks), ...(built.constant ? constantResults(workspaceDir, built) : [])];
}

/**
 * The checks that a search task's changed functions use the shared constant and that the constant
 * keeps its value, so a function that only has the right number written into it does not pass.
 * @param workspaceDir - the workspace
 * @param built - the built search task
 */
function constantResults(workspaceDir, built) {
  const { file, name, line } = built.constant;
  const body = (text, fn) => { const start = (text || "").indexOf(`def ${fn}(`); if (start < 0) return ""; const rest = text.slice(start + 1); const next = rest.search(/\n(def |class |\S)/); return next < 0 ? rest : rest.slice(0, next); };
  const uses = built.placeFiles.map((p) => ({ label: `${p.name} uses ${name}`, ok: new RegExp(`\\b${name}\\b`).test(body(readText(workspaceDir, p.file), p.name)) }));
  const kept = (readText(workspaceDir, file) || "").split("\n").some((l) => l.trim() === line);
  return [...uses, { label: `${file} keeps ${line}`, ok: kept }];
}

/**
 * Checks the files a session task's later phases ask for.
 * @param workspaceDir - the workspace
 * @param task - the task.json object
 * @param built - the built base task
 */
function sessionResults(workspaceDir, task, built) {
  const expectFiles = resolveExtra(task.params.expectFiles || {}, built);
  return Object.entries(expectFiles).map(([file, want]) => { const got = readText(workspaceDir, file); return { label: file, ok: got !== null && got.trim() === want.trim(), note: got === null ? "missing" : got.trim().slice(0, 80) }; });
}

/**
 * Verifies a workspace: every check of the task's group, plus a session task's own files.
 * @param workspaceDir - the workspace
 * @param task - the task.json object
 */
export function verifyTask(workspaceDir, task) {
  const built = buildTask(task);
  const group = task.group === "session" ? task.params.base.group : task.group;
  const results = groupResults(workspaceDir, group, built);
  if (task.group === "session") results.push(...sessionResults(workspaceDir, task, built));
  return verdictOf(results);
}
