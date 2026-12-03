// Reference solution: the code fixes are the files copied from solution/. This script does the
// config edits, runs the tool steps in order, writes the adjustments and the changelog entry.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Runs a command in the workspace and returns its output; throws unless it exits with 0.
 * @param ws - the workspace
 * @param command - the program
 * @param args - its arguments
 */
function run(ws, command, ...args) {
  const r = spawnSync(command, args, { cwd: ws, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${r.stdout}${r.stderr}`);
  return r.stdout;
}

/**
 * Rounds a money text divided by a number to cents, halves up, using whole cents.
 * @param text - the amount, such as "1395.00"
 * @param divisor - 10 or 20
 */
function share(text, divisor) {
  return (Math.floor(Math.round(Number(text) * 100) / divisor + 0.5) / 100).toFixed(2);
}

/**
 * Reads a JSON file, changes it with a function and writes it back.
 * @param file - the JSON file
 * @param change - receives the parsed data and changes it
 */
function editJson(file, change) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  change(data);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

/**
 * Applies the steps of the reference solution to the workspace.
 * @param ws - the workspace
 */
export async function solve(ws) {
  const tool = (...a) => run(ws, "python", "tool.py", ...a);
  const stages = () => run(ws, "python", "-m", "pipeline.stages");
  const configPath = path.join(ws, "config.json");
  const out1 = tool("start");
  tool("validate");
  editJson(configPath, (c) => { c.base_currency = /currency of record (\w+)/.exec(out1)[1]; });
  tool("currency");
  const rateTable = /rate table (rt-\w+)/.exec(tool("quote"))[1];
  tool("convert");
  editJson(configPath, (c) => { c.tiers.push({ min: 1500, pct: 7 }); });
  tool("tiers");
  tool("totals");
  tool("snapshot");
  tool("regions");
  tool("render");
  tool("invoices");
  tool("due");
  const totalsPath = path.join(ws, "out", "totals.json");
  const top = tool("top", JSON.parse(fs.readFileSync(totalsPath, "utf8"))[0].customer);
  const [, c1, n1, g1] = /1 (\S+) net (\S+) gross (\S+)/.exec(top);
  const [, c2, , g2] = /2 (\S+) net (\S+) gross (\S+)/.exec(top);
  const file = path.join(ws, "data", "adjustments.csv");
  fs.writeFileSync(file, `customer,amount\n${c1},-${share(n1, 10)}\n`);
  stages();
  tool("adjust");
  fs.appendFileSync(file, `${c2},-${share(g2, 20)}\n`);
  stages();
  tool("adjust2");
  tool("regions2");
  const sixth = JSON.parse(fs.readFileSync(totalsPath, "utf8"))[5].net;
  editJson(configPath, (c) => { c.min_invoice = sixth; });
  stages();
  tool("minimum");
  tool("carryover");
  tool("final");
  editJson(configPath, (c) => { c.rate_table = rateTable; });
  stages();
  tool("reconcile");
  const seal = /seal (\w+)/.exec(tool("seal"))[1];
  const batch = JSON.parse(fs.readFileSync(path.join(ws, "batch.json"), "utf8")).id;
  const log = path.join(ws, "CHANGELOG.md");
  fs.writeFileSync(log, fs.readFileSync(log, "utf8").replace("## Earlier batches", `## ${batch}\n\nSealed ${seal}\n\n## Earlier batches`));
  tool("check-seal");
}
