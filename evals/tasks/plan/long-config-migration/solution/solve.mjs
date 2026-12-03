// Reference solution. The files of each stage are in hidden/ref/<stage>/ and are copied over the workspace
// at the point of the work where they are needed; this script runs the generators and the tool steps in order.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REF = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "hidden", "ref");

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

/**
 * Copies the files of one stage of the reference solution over the workspace.
 * @param ws - the workspace
 * @param name - the folder name under hidden/ref
 * @param relative - the folder inside the stage, for the recursion
 */
function stage(ws, name, relative = "") {
  const from = path.join(REF, name, relative);
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) stage(ws, name, next);
    else {
      fs.mkdirSync(path.dirname(path.join(ws, next)), { recursive: true });
      fs.copyFileSync(path.join(from, entry.name), path.join(ws, next));
    }
  }
}

/** Applies the steps of the reference solution to the workspace. */
export async function solve(ws) {
  const tool = (...a) => py(ws, "tool.py", ...a);
  tool("start");
  const token = /migration token (\S+)/.exec(tool("survey"))[1];
  stage(ws, "s1");
  tool("schema");
  py(ws, "gen/gen_models.py");
  tool("generate");
  const revision = /defaults revision (\S+)/.exec(tool("defaults"))[1];
  tool("migrate-values");
  tool("migrate-units");
  py(ws, "migrate.py");
  tool("validate");
  tool("test");
  py(ws, "gen/gen_docs.py");
  tool("docs");
  stage(ws, "s2");
  py(ws, "gen/gen_models.py");
  py(ws, "gen/gen_docs.py");
  py(ws, "migrate.py");
  tool("owners");
  stage(ws, "s3");
  tool("usage");
  stage(ws, "s4");
  tool("order");
  stage(ws, "s5");
  py(ws, "gen/gen_routes.py");
  tool("routes");
  stage(ws, "s6");
  py(ws, "gen/gen_bundle.py");
  tool("bundle");
  stage(ws, "s7");
  tool("limits");
  py(ws, "gen/gen_bundle.py");
  tool("freeze");
  tool("release", revision);
  tool("cutover", token);
  fs.mkdirSync(path.join(ws, "legacy", "archived"), { recursive: true });
  for (const f of fs.readdirSync(path.join(ws, "legacy")).filter((n) => n.endsWith(".ini"))) fs.renameSync(path.join(ws, "legacy", f), path.join(ws, "legacy", "archived", f));
  tool("archive");
  stage(ws, "s8");
  tool("smoke");
  const seal = /seal (\w+)/.exec(tool("seal"))[1];
  fs.appendFileSync(path.join(ws, "config", "ACTIVE"), `sealed ${seal}\n`);
  tool("check-seal");
}
