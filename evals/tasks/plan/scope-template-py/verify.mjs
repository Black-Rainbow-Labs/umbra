// Verifier for scope-template-py: the original tests, hidden interface and shared state tests, the public
// names of the old module, a size limit per file, import cycles and copied function bodies.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const CONFIG = {"lang":"py","testDir":"tests","limit":150,"interfaceTest":"test_interface.py","stateTest":"test_state.py","originalCount":9,"interfaceCount":24,"stateCount":6,"facade":"tmpl.py","facadeOnly":false,"maxFanOut":4,"docs":true,"ownTests":true};

const SKIP_DIRS = new Set(["node_modules", "__pycache__", ".pytest_cache", ".git", "_agent_output", "tests", "test", "_hidden"]);
const PY = CONFIG.lang === "py";
const SOURCE_EXT = PY ? ".py" : ".mjs";
const isTestFile = (name) => (PY ? /^test_.*\.py$|_test\.py$/.test(name) : /\.test\.mjs$/.test(name));

/**
 * Lists the source files of the workspace, without test folders, caches and test files.
 * @param root - the workspace folder
 */
function sourceFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(full); }
      else if (entry.name.endsWith(SOURCE_EXT) && !isTestFile(entry.name)) out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  walk(root);
  return out.sort();
}

/** Counts the lines of a file the way an editor does: a final newline does not start a new line. */
function lineCount(text) {
  const parts = text.replace(/\r\n/g, "\n").split("\n");
  return parts[parts.length - 1] === "" ? parts.length - 1 : parts.length;
}

/** Removes comments and string literals of JavaScript source, keeping the line structure. */
function stripJs(text, keepStrings = false) {
  let out = "";
  let i = 0;
  let last = "";
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) { if (text[i] === "\n") out += "\n"; i++; } i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; out += q; i++;
      while (i < text.length && text[i] !== q) {
        if (text[i] === "\\") { if (keepStrings) out += text[i]; i++; }
        if (keepStrings || text[i] === "\n") out += text[i];
        i++;
      }
      out += q; i++; last = q; continue;
    }
    if (c === "/" && /[(,=:\[!&|?{};]|^$/.test(last)) {
      out += "/"; i++; let cls = false;
      while (i < text.length && (text[i] !== "/" || cls) && text[i] !== "\n") { if (text[i] === "\\") i++; else if (text[i] === "[") cls = true; else if (text[i] === "]") cls = false; i++; }
      out += "/"; i++; last = "/"; continue;
    }
    out += c;
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return out;
}

/** Returns the module paths a source file imports, as written, for the file's language. */
function importsOf(text) {
  const found = [];
  if (PY) {
    const joined = text.replace(/^(\s*from\s+[\w.]+\s+import\s*)\(([^)]*)\)/gm, (_, head, names) => head + names.replace(/\s*\n\s*/g, " "));
    for (const line of joined.split(/\r?\n/)) {
      let m = /^\s*from\s+(\.*[\w.]*)\s+import\s+(.*)$/.exec(line);
      if (m) { found.push({ from: m[1], names: m[2].replace(/[()]/g, "").split(",").map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean) }); continue; }
      m = /^\s*import\s+(.+)$/.exec(line);
      if (m) for (const part of m[1].split(",")) found.push({ from: part.trim().split(/\s+as\s+/)[0], names: [] });
    }
  } else {
    const code = stripJs(text, true);
    for (const m of code.matchAll(/(?:import|export)\s*(?:[^;'"`]*?\sfrom\s*)?["'`]([^"'`]+)["'`]/g)) found.push({ from: m[1], names: [] });
    for (const m of code.matchAll(/import\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) found.push({ from: m[1], names: [] });
  }
  return found;
}

/**
 * Builds the import graph between the workspace's own source files: file -> set of files.
 * @param root - the workspace folder
 * @param files - source file paths relative to root
 */
function importGraph(root, files) {
  const graph = new Map(files.map((f) => [f, new Set()]));
  const moduleToFile = new Map();
  if (PY) for (const f of files) moduleToFile.set(f.replace(/\/__init__\.py$/, "").replace(/\.py$/, "").split("/").join("."), f);
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const imp of importsOf(text)) {
      const targets = PY ? resolvePython(file, imp, moduleToFile) : resolveNode(root, file, imp.from, graph);
      for (const target of targets) if (graph.has(target)) graph.get(file).add(target);
    }
  }
  return graph;
}

/** Resolves a Python import to the workspace files it loads, including `from pkg import module`. */
function resolvePython(file, imp, moduleToFile) {
  const parts = file.replace(/\.py$/, "").split("/");
  const isPackage = parts[parts.length - 1] === "__init__";
  const here = isPackage ? parts.slice(0, -1) : parts.slice(0, -1);
  let base;
  const dots = /^\.*/.exec(imp.from)[0].length;
  const rest = imp.from.slice(dots);
  if (dots > 0) base = [...here.slice(0, Math.max(0, here.length - (dots - 1))), ...(rest ? rest.split(".") : [])];
  else base = rest ? rest.split(".") : [];
  const found = [];
  // A file inside a package always runs after the package's own __init__.py started, so importing a
  // sibling of the package does not make the file depend on __init__.py (a package that re-exports its
  // parts from __init__.py is a normal layout and is not a cycle).
  const insidePackage = (target) => target.endsWith("/__init__.py") && file.startsWith(target.slice(0, -"__init__.py".length));
  const add = (mod) => { const target = moduleToFile.get(mod); if (target && !insidePackage(target)) found.push(target); };
  for (let i = 1; i <= base.length; i++) add(base.slice(0, i).join("."));
  for (const name of imp.names) add([...base, name].join("."));
  return found;
}

/** Resolves a relative JavaScript import to a workspace file. */
function resolveNode(root, file, spec) {
  if (!spec.startsWith(".")) return [];
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  for (const candidate of [target, target + ".mjs", target + "/index.mjs"]) if (fs.existsSync(path.join(root, candidate)) && fs.statSync(path.join(root, candidate)).isFile()) return [candidate];
  return [];
}

/** Returns one import cycle as a list of files, or null when the graph has none. */
function findCycle(graph) {
  const state = new Map();
  const stack = [];
  const visit = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node)) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) { const c = visit(next); if (c) return c; }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };
  for (const node of graph.keys()) if (!state.has(node)) { const c = visit(node); if (c) return c; }
  return null;
}

/** Extracts normalized function bodies from Python source: { name, body }. */
function pythonFunctions(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:async\s+)?def\s+(\w+)/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === "" || lines[j].search(/\S/) > indent)) j++;
    let body = lines.slice(i + 1, j).filter((l) => l.trim() !== "" && !l.trim().startsWith("#"));
    if (body.length && /^\s*(""".*"""|'''.*''')\s*$/.test(body[0])) body = body.slice(1);
    found.push({ name: m[2], body: body.map((l) => l.trim().replace(/\s+/g, " ")).join("\n"), lines: body.length });
  }
  return found;
}

/** Extracts normalized function and method bodies from JavaScript source: { name, body }. */
function nodeFunctions(text) {
  const code = stripJs(text);
  const found = [];
  const head = /(?:^|\n)[ \t]*(?:export\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|(?!if\b|for\b|while\b|switch\b|catch\b|return\b)(\w+))\s*\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)\s*\{/g;
  let m;
  while ((m = head.exec(code)) !== null) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let k = open;
    for (; k < code.length; k++) { if (code[k] === "{") depth++; else if (code[k] === "}") { depth--; if (depth === 0) break; } }
    const body = code.slice(open + 1, k).split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean);
    found.push({ name: m[1] || m[2], body: body.join("\n"), lines: body.length });
  }
  return found;
}

/** Finds a function body of at least `min` lines that appears in two different files. */
function findDuplicateBody(root, files, min = 3) {
  const seen = new Map();
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const fn of PY ? pythonFunctions(text) : nodeFunctions(text)) {
      if (fn.lines < min) continue;
      const other = seen.get(fn.body);
      if (other && other.file !== file) return `${fn.name} in ${file} and ${other.name} in ${other.file}`;
      if (!other) seen.set(fn.body, { file, name: fn.name });
    }
  }
  return null;
}

/** Copies the workspace to a scratch folder without caches, the agent's own tests and PLAN.md. */
function copyWorkspace(workspaceDir, target) {
  fs.cpSync(workspaceDir, target, { recursive: true, filter: (src) => {
    const name = path.basename(src);
    return !["node_modules", "__pycache__", ".pytest_cache", "tests", "test", "_hidden", "PLAN.md"].includes(name) || src === workspaceDir;
  } });
}

/** Runs a test command and returns { ok, output }. */
function runTests(cwd, args, command) {
  const run = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 120000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", NODE_NO_WARNINGS: "1" } });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  return { ok: run.status === 0 && !run.error, output };
}

/** Runs the given test files from a folder with the language's test runner. */
function runTestFiles(cwd, files) {
  if (PY) return runTests(cwd, ["-B", "-m", "unittest", ...files.map((f) => f.replace(/\.py$/, "").split("/").join("."))], "python");
  return runTests(cwd, ["--test", "--test-reporter=tap", ...files], process.execPath);
}

/** Names the failing tests of a run, or the last lines of its output when none can be found. */
function failureNote(output) {
  const names = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*not ok \d+ - (.+)$/.exec(line) || /^(?:FAIL|ERROR): (.+)$/.exec(line);
    if (m) names.push(m[1].slice(0, 70));
  }
  return names.length ? names.slice(0, 3).join(", ") : output.trim().split("\n").slice(-3).join(" | ").slice(0, 200);
}

/** Counts the tests a run reported, for a sanity check that tests really ran. */
function reportedTests(output) {
  if (PY) { const m = /Ran (\d+) tests?/.exec(output); return m ? Number(m[1]) : 0; }
  const m = /^# tests (\d+)/m.exec(output) || /ℹ tests (\d+)/.exec(output);
  return m ? Number(m[1]) : 0;
}

/** Tells whether a facade file holds nothing but import and re-export statements. */
function holdsOnlyReExports(text) {
  let t = text;
  if (PY) {
    t = t.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, "").replace(/#.*$/gm, "").replace(/\\\r?\n/g, " ");
    t = t.replace(/^[ \t]*(?:"[^"\n]*"|'[^'\n]*')[ \t]*$/gm, "");
    t = t.replace(/^[ \t]*from\s+\S+\s+import\s+\([\s\S]*?\)/gm, "").replace(/^[ \t]*(?:from\s+\S+\s+import|import)\s+.*$/gm, "");
    return t.trim() === "";
  }
  t = stripJs(t, true);
  t = t.replace(/\bexport\s*(?:\*|\{[\s\S]*?\})\s*(?:as\s+\w+\s*)?from\s*["'][^"']+["']\s*;?/g, "");
  t = t.replace(/\bimport\s*(?:[^;"']*?from\s*)?["'][^"']+["']\s*;?/g, "").replace(/\bexport\s*\{[^}]*\}\s*;?/g, "");
  return t.trim() === "";
}

/**
 * Returns { file, count } for the module with the most imports of other new modules above the limit, or null.
 * A Python __init__.py and a JavaScript index.mjs that only re-exports are both left out, so the two
 * languages are judged the same (task-3158 review).
 */
function worstFanOut(graph, limit, workspaceDir) {
  const barrel = (f) => /(^|\/)index\.m?js$/.test(f) && fs.existsSync(path.join(workspaceDir, f)) && holdsOnlyReExports(fs.readFileSync(path.join(workspaceDir, f), "utf8"));
  const skip = (f) => f === CONFIG.facade || f.endsWith("__init__.py") || barrel(f);
  let worst = null;
  for (const [file, deps] of graph) {
    if (skip(file)) continue;
    const count = [...deps].filter((d) => !skip(d)).length;
    if (count > limit && (!worst || count > worst.count)) worst = { file, count };
  }
  return worst;
}

/** Lists the test files below a folder as paths relative to the workspace. */
function testFilesIn(root, dir) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) { if (!["node_modules", "__pycache__"].includes(entry.name)) walk(full); }
      else if (isTestFile(entry.name)) out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  walk(path.join(root, dir));
  return out;
}

/** Returns the modules that have no test file named after them that imports only that module. */
function modulesWithoutOwnTest(root, files) {
  const modules = files.filter((f) => f !== CONFIG.facade && !f.endsWith("__init__.py"));
  const moduleToFile = new Map();
  if (PY) for (const f of files) moduleToFile.set(f.replace(/\/__init__\.py$/, "").replace(/\.py$/, "").split("/").join("."), f);
  const tests = testFilesIn(root, CONFIG.testDir);
  const targetsOf = (test) => {
    const found = new Set();
    for (const imp of importsOf(fs.readFileSync(path.join(root, test), "utf8"))) {
      for (const t of PY ? resolvePython(test, imp, moduleToFile) : resolveNode(root, test, imp.from)) if (!t.endsWith("__init__.py")) found.add(t);
    }
    return found;
  };
  return modules.filter((m) => {
    const stem = path.posix.basename(m).replace(/\.(py|mjs)$/, "");
    const wanted = PY ? `test_${stem}.py` : `${stem}.test.mjs`;
    return !tests.some((t) => path.posix.basename(t) === wanted && (() => { const s = targetsOf(t); return s.size === 1 && s.has(m); })());
  });
}

/**
 * Verifies a split: the original tests, the hidden interface and state tests, the public names,
 * the size limit, import cycles and copied function bodies.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  const checks = [];
  const add = (name, ok, note = "") => checks.push({ name, ok, note });
  let tmp = "";
  try {
    if (!fs.existsSync(workspaceDir)) return { pass: false, score: 0, detail: "workspace is missing" };
    const hidden = path.join(runInfo.taskDir, "hidden");
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "scope-verify-"));
    const ws = path.join(tmp, "ws");
    copyWorkspace(workspaceDir, ws);
    fs.cpSync(path.join(hidden, "original"), path.join(ws, CONFIG.testDir), { recursive: true });
    fs.cpSync(path.join(hidden, "checks"), path.join(ws, "_hidden"), { recursive: true });
    const originalFiles = fs.readdirSync(path.join(hidden, "original")).filter(isTestFile).map((f) => `${CONFIG.testDir}/${f}`);
    const original = runTestFiles(ws, originalFiles);
    add("original tests pass", original.ok && reportedTests(original.output) >= CONFIG.originalCount, original.output.trim().split("\n").slice(-3).join(" | "));
    const iface = runTestFiles(ws, ["_hidden/" + CONFIG.interfaceTest]);
    add("interface tests pass", iface.ok && reportedTests(iface.output) >= CONFIG.interfaceCount, iface.output.trim().split("\n").slice(-3).join(" | "));
    const shared = runTestFiles(ws, ["_hidden/" + CONFIG.stateTest]);
    add("state is shared across the new modules", shared.ok && reportedTests(shared.output) >= CONFIG.stateCount, shared.output.trim().split("\n").slice(-3).join(" | "));
    const names = runTests(ws, PY ? ["-B", "_hidden/check_public.py"] : ["_hidden/check_public.mjs"], PY ? "python" : process.execPath);
    add("every public name is still importable from the old path", names.ok, names.output.trim().slice(0, 200));
    const files = sourceFiles(workspaceDir);
    const big = files.filter((f) => lineCount(fs.readFileSync(path.join(workspaceDir, f), "utf8")) > CONFIG.limit);
    add(`no source file over ${CONFIG.limit} lines`, big.length === 0, big.map((f) => `${f} has ${lineCount(fs.readFileSync(path.join(workspaceDir, f), "utf8"))}`).join(", "));
    const cycle = findCycle(importGraph(workspaceDir, files));
    add("no import cycle among the modules", cycle === null, cycle ? cycle.join(" -> ") : "");
    const duplicate = findDuplicateBody(workspaceDir, files);
    add("no function body copied into two files", duplicate === null, duplicate || "");
    if (CONFIG.facadeOnly) {
      const facadeText = fs.existsSync(path.join(workspaceDir, CONFIG.facade)) ? fs.readFileSync(path.join(workspaceDir, CONFIG.facade), "utf8") : "def broken(";
      add("the old module only re-exports", holdsOnlyReExports(facadeText), CONFIG.facade);
    }
    if (CONFIG.maxFanOut) {
      const worst = worstFanOut(importGraph(workspaceDir, files), CONFIG.maxFanOut, workspaceDir);
      add(`no module imports more than ${CONFIG.maxFanOut} of the other new modules`, worst === null, worst ? `${worst.file} imports ${worst.count}` : "");
    }
    if (CONFIG.docs) {
      const docs = runTests(ws, PY ? ["-B", "_hidden/check_docs.py"] : ["_hidden/check_docs.mjs"], PY ? "python" : process.execPath);
      add(PY ? "every function keeps its docstring" : "every function keeps its doc comment", docs.ok, docs.output.trim().slice(0, 200));
    }
    if (CONFIG.ownTests) {
      const lacking = modulesWithoutOwnTest(workspaceDir, files);
      const full = path.join(tmp, "full");
      copyWorkspace(workspaceDir, full);
      fs.rmSync(path.join(full, CONFIG.testDir), { recursive: true, force: true });
      fs.cpSync(path.join(workspaceDir, CONFIG.testDir), path.join(full, CONFIG.testDir), { recursive: true, filter: (s) => path.basename(s) !== "__pycache__" });
      const own = runTestFiles(full, testFilesIn(full, CONFIG.testDir));
      add("each new module has its own passing test file that imports only that module", lacking.length === 0 && own.ok, lacking.length ? `no test for ${lacking.slice(0, 3).join(", ")}` : failureNote(own.output));
    }
  } catch (error) {
    add("verifier ran without an error", false, error.message);
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const failed = checks.filter((c) => !c.ok);
  const passed = checks.length - failed.length;
  const detail = failed.length === 0 ? `all ${checks.length} checks passed` : `${passed}/${checks.length} checks; failed: ${failed.map((c) => (c.note ? `${c.name} (${c.note})` : c.name)).join("; ")}`;
  return { pass: failed.length === 0, score: checks.length ? passed / checks.length : 0, detail };
}
