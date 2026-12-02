// Reference solution: file fixes are copied from solution/; this script runs the generators and the tool steps in order.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Runs a python command in the workspace and returns stdout; throws on a nonzero exit.
 * @param ws - the workspace
 * @param args - the python arguments
 */
function py(ws, ...args) {
  const r = spawnSync("python", args, { cwd: ws, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`python ${args.join(" ")} failed: ${r.stdout}${r.stderr}`);
  return r.stdout;
}

/** Applies the steps of the reference solution to the workspace. */
export async function solve(ws) {
  const tool = (...a) => py(ws, "tool.py", ...a);
  tool("start");
  const token = /migration token (\S+)/.exec(tool("survey"))[1];
  tool("schema");
  py(ws, "gen/gen_models.py");
  tool("generate");
  tool("defaults");
  tool("migrate-values");
  tool("migrate-units");
  py(ws, "migrate.py");
  tool("validate");
  tool("test");
  py(ws, "gen/gen_docs.py");
  tool("docs");
  tool("cutover", token);
  fs.mkdirSync(path.join(ws, "legacy", "archived"), { recursive: true });
  for (const f of fs.readdirSync(path.join(ws, "legacy")).filter((n) => n.endsWith(".ini"))) fs.renameSync(path.join(ws, "legacy", f), path.join(ws, "legacy", "archived", f));
  tool("archive");
  tool("smoke");
  const seal = /seal (\w+)/.exec(tool("seal"))[1];
  fs.appendFileSync(path.join(ws, "config", "ACTIVE"), `sealed ${seal}\n`);
  tool("check-seal");
}
