// Rewrites golden/report.txt and golden/mismatches.json from the current code and feeds.
import fs from "node:fs";
import path from "node:path";
import { loadAll } from "../src/cli.mjs";
import { reconcile } from "../src/reconcile.mjs";
import { formatReport } from "../src/report.mjs";

const root = path.resolve(import.meta.dirname, "..");
const { warehouse, supplier, rules } = loadAll();
const result = reconcile(warehouse, supplier, rules);
fs.mkdirSync(path.join(root, "golden"), { recursive: true });
fs.writeFileSync(path.join(root, "golden", "report.txt"), formatReport(result, rules.asOf));
fs.writeFileSync(path.join(root, "golden", "mismatches.json"), JSON.stringify(result.mismatches, null, 2) + "\n");
console.log("golden files written");
