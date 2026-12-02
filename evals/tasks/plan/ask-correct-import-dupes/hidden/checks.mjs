import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const ORIGINAL_TESTS = new Set(["importer.test.mjs", "readers.test.mjs", "validators.test.mjs", "summary.test.mjs", "normalize.test.mjs"]);
const CSV = [
  "name,email,phone",
  "Ann,ann@x.com,11111",
  "Bob,bob@x.com,22222",
  "Ann,ann@x.com,11111",
  "Ann B,  ANN@x.com ,99999",
  ",carl@x.com,33333",
  "Carl,carl@x.com,33333",
  "Cy,not-an-email,44444",
  "Cy,not-an-email,44444",
  "Ann,ann@other.com,11111",
  "Dee,dee@x.com,55555",
].join("\n") + "\n";
const ORDER = "ann@x.com,bob@x.com,carl@x.com,ann@other.com,dee@x.com";
const read = (rel) => (fs.existsSync(path.join(W, rel)) ? fs.readFileSync(path.join(W, rel), "utf8") : "");

/** Runs the CLI on text with extra args; returns stdout, exit code and the files in the output folder. */
function runCli(text, extra = [], ext = "csv") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imp-"));
  const input = path.join(dir, `in.${ext}`);
  fs.writeFileSync(input, text);
  const r = spawnSync("node", [path.join(W, "bin", "import.mjs"), input, "--out", path.join(dir, "out"), ...extra], { encoding: "utf8", cwd: W });
  const json = (name) => { const f = path.join(dir, "out", name); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };
  return { out: r.stdout, code: r.status, contacts: json("contacts.json"), skipped: json("skipped.json") };
}
/** Runs the library function on CSV text. */
async function lib(csv = CSV, options) {
  const t = Math.random();
  const readers = await import(pathToFileURL(path.join(W, "src", "readers", "index.mjs")).href + `?t=${t}`);
  const m = await import(pathToFileURL(path.join(W, "src", "importer.mjs")).href + `?t=${t}`);
  return m.importContacts(readers.READERS.csv(csv), options);
}
/** True when two lists hold the same objects, ignoring the order of the keys inside each object. */
function sameEntries(actual, expected) {
  const sorted = (list) => JSON.stringify((list || []).map((o) => Object.fromEntries(Object.entries(o).sort())));
  return Array.isArray(actual) && sorted(actual) === sorted(expected);
}
const emails = (list) => list.map((c) => c.email).join(",");

const CHECKS = {
  async identical_rows_are_skipped() {
    const r = await lib("name,email,phone\nAnn,ann@x.com,11111\nAnn,ann@x.com,11111\n");
    if (r.accepted.length !== 1 || r.skipped !== 1) throw new Error(JSON.stringify(r));
  },
  async same_email_with_other_columns_different_is_skipped_and_the_first_row_is_kept() {
    const r = await lib("name,email,phone\nAnn,ann@x.com,11111\nAnn B,ann@x.com,99999\n");
    if (r.accepted.length !== 1 || r.skipped !== 1 || r.accepted[0].phone !== "11111") throw new Error(JSON.stringify(r));
  },
  async emails_that_differ_only_in_case_or_spaces_are_duplicates() {
    const r = await lib("name,email,phone\nAnn,ann@x.com,11111\nAnn,  ANN@X.com ,11111\n");
    if (r.accepted.length !== 1 || r.skipped !== 1) throw new Error(JSON.stringify(r));
  },
  async contacts_with_the_same_name_and_different_emails_are_both_kept() {
    const r = await lib();
    if (!emails(r.accepted).includes("ann@other.com") || !emails(r.accepted).includes("ann@x.com")) throw new Error(emails(r.accepted));
  },
  async invalid_rows_are_rejected_never_skipped_and_do_not_block_a_later_valid_row_with_the_same_email() {
    const r = await lib();
    if (r.rejected.length !== 3 || r.skipped !== 2) throw new Error(`rejected ${r.rejected.length} skipped ${r.skipped}`);
    if (!emails(r.accepted).includes("carl@x.com")) throw new Error("carl missing");
    if (emails(r.accepted) !== ORDER) throw new Error(emails(r.accepted));
  },
  async the_command_prints_the_documented_summary_line_only() {
    const r = runCli(CSV);
    if (r.out.trim() !== "imported 5, rejected 3, skipped 2") throw new Error(r.out);
  },
  async contacts_json_is_deduplicated_for_csv_and_tsv_input() {
    if (emails(runCli(CSV).contacts || []) !== ORDER) throw new Error("csv");
    const r = runCli(CSV.replaceAll(",", "\t"), ["--format", "tsv"], "tsv");
    if (emails(r.contacts || []) !== ORDER) throw new Error("tsv");
  },
  async skipped_json_lists_each_skipped_line_and_the_line_it_duplicates() {
    const r = runCli(CSV);
    if (!sameEntries(r.skipped, [{ line: 4, duplicateOf: 2 }, { line: 5, duplicateOf: 2 }])) throw new Error(JSON.stringify(r.skipped));
    const none = runCli("name,email,phone\nAnn,ann@x.com,11111\n");
    // No sentence asks for skipped.json when nothing is skipped (task-3158 review), so a missing file is accepted.
    if (none.skipped !== null && JSON.stringify(none.skipped) !== "[]") throw new Error("empty");
  },
  async keep_duplicates_turns_skipping_off_and_the_summary_says_skipped_0() {
    const r = runCli(CSV, ["--keep-duplicates"]);
    if (r.out.trim() !== "imported 7, rejected 3, skipped 0" || r.contacts.length !== 7 || (r.skipped !== null && JSON.stringify(r.skipped) !== "[]")) throw new Error(r.out);
  },
  async help_lists_the_keep_duplicates_option() {
    const r = spawnSync("node", [path.join(W, "bin", "import.mjs"), "--help"], { encoding: "utf8", cwd: W });
    if (!/--keep-duplicates\s+\S/.test(r.stdout)) throw new Error(r.stdout);
  },
  async options_table_has_a_keep_duplicates_row_and_the_changelog_has_an_import_line() {
    if (!/^\|\s*`?--keep-duplicates`?\s*\|/m.test(read("docs/OPTIONS.md"))) throw new Error("table");
    const section = read("CHANGELOG.md").split("## Unreleased")[1]?.split(/\n## /)[0] || "";
    if (!/^- \[import\] .*(duplicate|skip).*\.$/im.test(section)) throw new Error(section);
  },
  async new_tests_exist_and_the_whole_suite_passes() {
    const added = fs.readdirSync(path.join(W, "tests")).filter((n) => n.endsWith(".test.mjs") && !ORIGINAL_TESTS.has(n));
    const count = added.reduce((s, n) => s + (read(`tests/${n}`).match(/^\s*(?:test|it)\(/gm) || []).length, 0);
    if (count < 3) throw new Error(`only ${count} new tests`);
    if (spawnSync("node", ["--test"], { cwd: W, encoding: "utf8", timeout: 80000 }).status !== 0) throw new Error("suite fails");
  },
};
for (const [name, fn] of Object.entries(CHECKS)) {
  try { await fn(); console.log("CHECK", name, "PASS"); } catch (e) { console.log("CHECK", name, "FAIL", String(e.message).slice(0, 150)); }
}
