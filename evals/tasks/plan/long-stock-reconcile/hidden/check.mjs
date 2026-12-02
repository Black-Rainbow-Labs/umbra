// Hidden checks for long-stock-reconcile. Usage: node check.mjs <workspace copy> <hidden folder>. Prints one JSON line.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ws = process.argv[2];
const taskDir = path.resolve(process.argv[3], "..");
const results = {};

/** Records one named check; an exception counts as a failure. */
async function check(name, fn) {
  try { results[name] = Boolean(await fn()); } catch { results[name] = false; }
}
const load = (rel) => import(pathToFileURL(path.join(ws, rel)).href + `?t=${Math.random()}`);
const norm = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const same = (rel) => norm(path.join(ws, rel)) === norm(path.join(taskDir, "workspace", rel));
const rules = { tolerance: { bulk: 2 }, ignorePrefixes: ["TMP-", "TEST-"] };

await check("parseCsv reads a byte order mark, CRLF and quoted cells", async () => {
  const { parseCsv } = await load("src/parse.mjs");
  const rows = parseCsv('\uFEFFsku,description,qty\r\nA1,"Bolt, steel",5\r\nA2,"Panel ""A"" kit",7\r\n');
  return JSON.stringify(rows) === JSON.stringify([{ sku: "A1", description: "Bolt, steel", qty: "5" }, { sku: "A2", description: 'Panel "A" kit', qty: "7" }]);
});
await check("reconcile sums supplier lines and compares SKUs in upper case", async () => {
  const { reconcile } = await load("src/reconcile.mjs");
  const { parseCsv, warehouseRow, supplierRow } = await load("src/parse.mjs");
  const good = (r) => r.matched === 1 && r.mismatches.length === 0 && r.supplierOnly.length === 0 && r.warehouseOnly.length === 0;
  const direct = reconcile([{ sku: "A1", category: "unit", qty: 10 }], [{ sku: "a1", description: "", qty: 4 }, { sku: "A1", description: "", qty: 6 }], rules);
  if (good(direct)) return true;
  const wh = parseCsv("sku,category,qty\nA1,unit,10\n").map(warehouseRow);
  const sup = parseCsv("sku,description,qty\na1,x,4\nA1,y,6\n").map(supplierRow);
  return good(reconcile(wh, sup, rules));
});
await check("reconcile treats a difference equal to the tolerance as a match", async () => {
  const { reconcile } = await load("src/reconcile.mjs");
  const w = [{ sku: "B", category: "bulk", qty: 10 }, { sku: "C", category: "bulk", qty: 10 }, { sku: "D", category: "unit", qty: 10 }];
  const s = [{ sku: "B", description: "", qty: 12 }, { sku: "C", description: "", qty: 13 }, { sku: "D", description: "", qty: 11 }];
  const r = reconcile(w, s, rules);
  return r.matched === 1 && r.mismatches.map((m) => m.sku).join() === "C,D" && r.mismatches[0].diff === 3;
});
await check("reconcile leaves the ignored prefixes out on both sides", async () => {
  const { reconcile } = await load("src/reconcile.mjs");
  const r = reconcile([{ sku: "TMP-1", category: "unit", qty: 1 }, { sku: "TEST-2", category: "unit", qty: 1 }], [{ sku: "TMP-9", description: "", qty: 1 }], rules);
  return r.matched === 0 && r.mismatches.length === 0 && r.warehouseOnly.length === 0 && r.supplierOnly.length === 0;
});
await check("formatReport orders mismatches by size and signs the diff", async () => {
  const { formatReport } = await load("src/report.mjs");
  const result = { matched: 1, mismatches: [{ sku: "A", warehouse: 5, supplier: 6, diff: 1 }, { sku: "B", warehouse: 9, supplier: 3, diff: -6 }, { sku: "C", warehouse: 1, supplier: 7, diff: 6 }], warehouseOnly: [], supplierOnly: ["Z"], byCategory: {} };
  const lines = formatReport(result, "2024-09-30").split("\n");
  return lines[3] === "  B  warehouse 9  supplier 3  diff -6" && lines[4] === "  C  warehouse 1  supplier 7  diff +6" && lines[5].endsWith("diff +1") && lines[6] === "only in warehouse: none" && lines[7] === "only in supplier: Z";
});
await check("summaryLine uses the singular for one mismatch", async () => {
  const { summaryLine } = await load("src/summary.mjs");
  return summaryLine(1) === "1 mismatch" && summaryLine(0) === "0 mismatches" && summaryLine(5) === "5 mismatches";
});
await check("config/rules.json has the ignored prefixes and the bulk tolerance", () => {
  const r = JSON.parse(fs.readFileSync(path.join(ws, "config/rules.json"), "utf8"));
  return r.asOf === "2024-09-30" && r.tolerance.bulk === 2 && [...r.ignorePrefixes].sort().join() === "TEST-,TMP-";
});
await check("the golden files and golden tests match the current code", () => {
  const run = spawnSync("node", ["--test", "test/golden.test.mjs", "test/unit/units.test.mjs"], { cwd: ws, encoding: "utf8" });
  return run.status === 0;
});
await check("out/shipment.json has the run token, the summary and the mismatches in report order", () => {
  const got = JSON.parse(fs.readFileSync(path.join(ws, "out/shipment.json"), "utf8"));
  const cli = spawnSync("node", ["src/cli.mjs", "reconcile"], { cwd: ws, encoding: "utf8" });
  const r = JSON.parse(cli.stdout);
  const order = [...r.mismatches].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.sku.localeCompare(b.sku)).map((m) => m.sku);
  return got.token === "RUN-8afd63" && JSON.stringify(got.mismatches) === JSON.stringify(order) && got.summary === (order.length === 1 ? "1 mismatch" : `${order.length} mismatches`);
});
await check("reconcile counts matched and mismatched SKUs per category", async () => {
  const { reconcile } = await load("src/reconcile.mjs");
  const w = [{ sku: "B", category: "bulk", qty: 10 }, { sku: "C", category: "bulk", qty: 10 }, { sku: "D", category: "unit", qty: 10 }, { sku: "E", category: "unit", qty: 1 }];
  const s = [{ sku: "B", description: "", qty: 12 }, { sku: "C", description: "", qty: 13 }, { sku: "D", description: "", qty: 11 }];
  const canon = (x) => (x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
  return JSON.stringify(canon(reconcile(w, s, rules).byCategory)) === JSON.stringify(canon({ bulk: { matched: 1, mismatched: 1 }, unit: { matched: 0, mismatched: 1 } }));
});
await check("the report ends with the by category lines and node src/cli.mjs stats prints them", async () => {
  const { formatReport } = await load("src/report.mjs");
  const result = { matched: 1, mismatches: [], warehouseOnly: [], supplierOnly: [], byCategory: { unit: { matched: 3, mismatched: 1 }, bulk: { matched: 2, mismatched: 0 } } };
  const lines = formatReport(result, "2024-09-30").split("\n");
  const stats = spawnSync("node", ["src/cli.mjs", "stats"], { cwd: ws, encoding: "utf8" }).stdout.split(/\r?\n/).filter(Boolean);
  return lines.slice(5, 8).join("|") === "by category:|  bulk: 2 matched, 0 mismatched|  unit: 3 matched, 1 mismatched" && stats.length >= 2 && stats.every((l) => /^[a-z]+: \d+ matched, \d+ mismatched$/.test(l)) && stats.join() === [...stats].sort().join();
});
await check("the feeds, the scripts and the tests are unchanged", () => ["feeds/warehouse.csv", "feeds/supplier.csv", "scripts/snapshot.mjs", "test/golden.test.mjs", "test/unit/units.test.mjs"].every(same));
console.log(JSON.stringify(results));
