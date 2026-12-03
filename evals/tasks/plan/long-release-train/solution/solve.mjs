// Reference solution: static fixes are the files copied from solution/; this script edits
// release.json, runs the scripts and the tool steps in order, and writes the docs table.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Runs a command in the workspace and returns stdout; throws on a nonzero exit.
 * @param ws - the workspace
 * @param command - the program
 * @param args - its arguments
 */
function run(ws, command, ...args) {
  const r = spawnSync(command, args, { cwd: ws, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${r.stdout}${r.stderr}`);
  return r.stdout;
}

/** Applies the steps of the reference solution to the workspace. */
export async function solve(ws) {
  const tool = (...a) => run(ws, "python", "tool.py", ...a);
  const file = path.join(ws, "release.json");
  const edit = (change) => { const r = JSON.parse(fs.readFileSync(file, "utf8")); change(r); fs.writeFileSync(file, JSON.stringify(r, null, 2) + "\n"); };
  const approval = /approval code (\w+)/.exec(tool("start"))[1];
  edit((r) => { r.order = run(ws, "node", "scripts/graph.mjs").split(/\s+/).filter(Boolean); });
  tool("order"); tool("versions"); tool("engines");
  for (const step of ["check-core", "check-utils", "check-api", "check-cli", "fragments"]) tool(step);
  run(ws, "node", "scripts/changelog.mjs", "--write");
  tool("changelog");
  run(ws, "node", "scripts/build.mjs");
  tool("build");
  tool("smoke");
  tool("surface");
  run(ws, "node", "scripts/changelog.mjs", "--write");
  tool("notes");
  run(ws, "node", "scripts/build.mjs");
  const rows = ["core", "utils", "api", "cli"].map((n) => `| ${n} | 2.4.0 | ${JSON.parse(fs.readFileSync(path.join(ws, "packages", n, "package.json"), "utf8")).engines.node} | ${fs.statSync(path.join(ws, "dist", `${n}.js`)).size} |`);
  const docs = path.join(ws, "docs", "compat.md");
  const head = fs.readFileSync(docs, "utf8").split("\n").filter((l) => !/^\| (core|utils|api|cli) /.test(l)).join("\n").trimEnd();
  fs.writeFileSync(docs, head + "\n" + rows.join("\n") + "\n");
  tool("docs");
  run(ws, "node", "scripts/lock.mjs", "--write");
  tool("lock");
  edit((r) => { r.budget = Object.fromEntries(["core", "utils", "api", "cli"].map((n) => [n, Math.ceil(fs.statSync(path.join(ws, "dist", `${n}.js`)).size / 100) * 100])); });
  tool("budget");
  tool("deprecated");
  const hash = /manifestHash (\w+)/.exec(run(ws, "node", "scripts/pack.mjs"))[1];
  tool("pack", hash);
  edit((r) => { r.tag = `v${r.version}`; r.manifest = hash; });
  tool("tag");
  edit((r) => { r.approval = approval; });
  tool("approve");
  edit((r) => { r.status = "published"; });
  tool("publish"); tool("final");
}
