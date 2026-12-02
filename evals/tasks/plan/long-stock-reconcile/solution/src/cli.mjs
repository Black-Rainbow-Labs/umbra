// Usage: node src/cli.mjs parse|reconcile|report|export [--out file] [--token text]
import fs from "node:fs";
import path from "node:path";
import { parseCsv, warehouseRow, supplierRow } from "./parse.mjs";
import { reconcile } from "./reconcile.mjs";
import { formatReport } from "./report.mjs";
import { summaryLine } from "./summary.mjs";

const root = path.resolve(import.meta.dirname, "..");

/** Loads the two feeds and the rules, and returns the parsed rows. */
export function loadAll() {
  const read = (name) => fs.readFileSync(path.join(root, "feeds", name), "utf8");
  return {
    warehouse: parseCsv(read("warehouse.csv")).map(warehouseRow),
    supplier: parseCsv(read("supplier.csv")).map(supplierRow),
    rules: JSON.parse(fs.readFileSync(path.join(root, "config", "rules.json"), "utf8")),
  };
}

/** Returns the value after a flag, or undefined. */
function flag(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Runs the command named on the command line. */
function main() {
  const command = process.argv[2];
  const { warehouse, supplier, rules } = loadAll();
  if (command === "parse") return console.log(JSON.stringify({ warehouse, supplier }));
  const result = reconcile(warehouse, supplier, rules);
  if (command === "reconcile") return console.log(JSON.stringify(result));
  if (command === "report") return process.stdout.write(formatReport(result, rules.asOf));
  if (command === "stats") {
    for (const name of Object.keys(result.byCategory).sort()) console.log(`${name}: ${result.byCategory[name].matched} matched, ${result.byCategory[name].mismatched} mismatched`);
    return;
  }
  if (command === "export") {
    const body = { asOf: rules.asOf, token: flag("--token"), summary: summaryLine(result.mismatches.length), mismatches: [...result.mismatches].sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.sku.localeCompare(y.sku)).map((m) => m.sku) };
    const out = path.join(root, flag("--out") || "out/shipment.json");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(body, null, 2) + "\n");
    return console.log(`wrote ${path.relative(root, out)}`);
  }
  console.error("unknown command");
  process.exit(2);
}

if (process.argv[1] === import.meta.filename) main();
