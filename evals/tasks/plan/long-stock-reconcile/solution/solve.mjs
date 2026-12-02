// Reference solution: code fixes are the files copied from solution/; this script runs the tool steps,
// the snapshot script and the export, and writes the seal.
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
  tool("start");
  const token = /run token (\S+)/.exec(tool("survey"))[1];
  for (const step of ["parse", "rules", "keys", "diffs", "report", "stats", "test"]) tool(step);
  run(ws, "node", "scripts/snapshot.mjs");
  tool("golden"); tool("docs");
  run(ws, "node", "src/cli.mjs", "export", "--token", token);
  tool("export");
  const seal = /seal (\w+)/.exec(tool("seal"))[1];
  fs.writeFileSync(path.join(ws, "out", "seal.txt"), `sealed ${seal}\n`);
  tool("check-seal");
}
