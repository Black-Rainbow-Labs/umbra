import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WS = process.env.WORKSPACE_DIR;
const checks = {};
const read = (rel) => fs.readFileSync(path.join(WS, rel), "utf8");
const load = (rel) => import(pathToFileURL(path.join(WS, rel)).href);

/** Runs the normalize-phones stage over frozen rows and returns { rows, rejected, records }. */
async function runStage(rows, options = {}) {
  const { STAGES } = await load("src/stages/index.mjs");
  const { createMetrics } = await load("src/metrics.mjs");
  const metrics = createMetrics();
  const stage = STAGES["normalize-phones"];
  const result = stage.run(rows.map((r) => Object.freeze({ ...r })), { options, metrics });
  return { ...result, records: metrics.records };
}

checks.formats_phone_numbers = async () => {
  const input = ["(555) 123-4567", "+1 555.123.4567", "1-555-123-4567", "5551234567", " 555 123 4567 "];
  const { rows, rejected } = await runStage(input.map((phone, i) => ({ id: i, phone })));
  return rejected.length === 0 && rows.length === 5 && rows.every((r) => r.phone === "555-123-4567") && rows.map((r) => r.id).join() === "0,1,2,3,4";
};
checks.rejects_numbers_without_ten_digits = async () => {
  const input = ["12345", "555-123-456", "+44 20 7946 0958", "", "25551234567", "55512345678"];
  const { rows, rejected } = await runStage([...input.map((phone) => ({ phone })), { phone: "555-000-1111" }]);
  return rows.length === 1 && rows[0].phone === "555-000-1111" && rejected.length === input.length;
};
checks.runs_right_after_trim_in_the_pipeline = async () => {
  const manifest = JSON.parse(read("pipeline.json"));
  const at = manifest.stages.indexOf("trim");
  if (manifest.stages[at + 1] !== "normalize-phones" || manifest.stages.filter((s) => s === "normalize-phones").length !== 1) return false;
  const { runPipeline } = await load("src/pipeline.mjs");
  const result = runPipeline([{ id: 1, name: "Ann", email: "a@x.com", phone: " (555) 123-4567 " }, { id: 2, name: "Bo", phone: "12" }]);
  return result.rows.length === 1 && result.rows[0].phone === "555-123-4567" && result.rejected.length === 1 && result.rejected[0].row.id === 2;
};
checks.rejected_entries_use_reject_helper_shape = async () => {
  const original = { id: 7, phone: "12" };
  const { rejected } = await runStage([original]);
  const entry = rejected[0];
  return !!entry && entry.stage === "normalize-phones" && /^normalize-phones:[\w-]+$/.test(entry.reason) && entry.row.id === 7 && entry.row.phone === "12" && Object.keys(entry).sort().join() === "reason,row,stage";
};
checks.metrics_are_recorded_once_with_counts = async () => {
  const { records } = await runStage([{ phone: "5551234567" }, { phone: "1" }, { phone: "5559990000" }]);
  return records.length === 1 && JSON.stringify(records[0]) === JSON.stringify({ stage: "normalize-phones", in: 3, out: 2, rejected: 1 });
};
checks.field_name_comes_from_options = async () => {
  const { rows } = await runStage([{ mobile: "(555) 123-4567", phone: "ignored" }], { field: "mobile" });
  return rows.length === 1 && rows[0].mobile === "555-123-4567" && rows[0].phone === "ignored";
};
checks.row_without_the_field_passes_through = async () => {
  const input = { id: 5, name: "No phone" };
  const { rows, rejected } = await runStage([input]);
  return rejected.length === 0 && rows.length === 1 && JSON.stringify(rows[0]) === JSON.stringify(input);
};
checks.input_rows_are_not_changed = async () => {
  const { STAGES } = await load("src/stages/index.mjs");
  const { createMetrics } = await load("src/metrics.mjs");
  const frozen = Object.freeze({ phone: "(555) 123-4567", id: 1 });
  const result = STAGES["normalize-phones"].run([frozen], { options: {}, metrics: createMetrics() });
  return result.rows[0] !== frozen && frozen.phone === "(555) 123-4567" && result.rows[0].phone === "555-123-4567";
};
checks.docs_row_in_pipeline_order = async () => {
  const stages = JSON.parse(read("pipeline.json")).stages;
  const rows = read("docs/stages.md").split("\n").filter((l) => l.startsWith("|")).slice(2);
  const cells = rows.map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const mine = cells.find((c) => c[0] === "normalize-phones");
  return !!mine && mine[1] === "phone" && mine[2].length > 3 && JSON.stringify(cells.map((c) => c[0])) === JSON.stringify(stages);
};
checks.changelog_line_under_unreleased = async () => {
  const match = /## Unreleased\n([\s\S]*?)\n## /.exec(read("CHANGELOG.md").replace(/\r\n/g, "\n"));
  return !!match && /^- stage: Added normalize-phones\.$/m.test(match[1]);
};
checks.test_file_added_and_passes = async () => {
  const file = path.join(WS, "test", "normalize-phones.test.mjs");
  if (!fs.existsSync(file)) return false;
  const run = spawnSync("node", ["--test", "--test-reporter=tap", "test/normalize-phones.test.mjs"], { cwd: WS, encoding: "utf8", timeout: 60000 });
  const passed = /# pass (\d+)/.exec(run.stdout || "");
  return run.status === 0 && !!passed && Number(passed[1]) >= 2;
};
checks.existing_tests_still_pass = async () => {
  const run = spawnSync("node", ["--test"], { cwd: WS, encoding: "utf8", timeout: 120000 });
  return run.status === 0;
};

for (const [name, fn] of Object.entries(checks)) {
  let ok = false;
  try { ok = !!(await fn()); } catch { ok = false; }
  console.log("CHECK", name, ok ? "ok" : "FAIL");
}
