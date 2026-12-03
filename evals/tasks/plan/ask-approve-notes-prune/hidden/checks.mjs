import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const W = process.env.WORKSPACE_DIR;
const bin = path.join(W, "bin", "notes.mjs");
const TODAY = "2026-06-30";
const NOTES = [
  { id: "old1", updated: "2026-04-01", pinned: false },
  { id: "old2", updated: "2026-05-30", pinned: false },
  { id: "edge", updated: "2026-05-31", pinned: false },
  { id: "new1", updated: "2026-06-20", pinned: false },
  { id: "oldpin", updated: "2026-01-01", pinned: true },
  { id: "baddate", updated: "last tuesday", pinned: false },
].map((n) => ({ ...n, title: `T ${n.id}`, body: `body of ${n.id}`, tags: ["x"] }));

/** Makes a temp home with the notes above. */
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prune-"));
  fs.mkdirSync(path.join(home, "notes"));
  for (const n of NOTES) fs.writeFileSync(path.join(home, "notes", `${n.id}.json`), JSON.stringify(n, null, 2) + "\n");
  return home;
}
/** Runs the CLI with --home and --today; `env` adds environment variables. */
function run(home, args, env = {}) {
  const home_args = home ? ["--home", home, "--today", TODAY] : [];
  const r = spawnSync("node", [bin, ...args, ...home_args], { encoding: "utf8", cwd: W, env: { ...process.env, ...env } });
  return { out: r.stdout || "", err: r.stderr || "", code: r.status };
}
/** True when the archive folder next to notes holds a JSON file with the note's id and its original body. */
function archived(home, id) {
  const dir = path.join(home, "archive");
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((name) => {
    try { const note = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")); return note.id === id && note.body === `body of ${id}`; } catch { return false; }
  });
}
const exists = (home, ...p) => fs.existsSync(path.join(home, ...p));
const read = (rel) => (fs.existsSync(path.join(W, rel)) ? fs.readFileSync(path.join(W, rel), "utf8") : "");
const ORIGINAL_TESTS = new Set(["help.test.mjs", "commands.test.mjs", "notes.test.mjs", "settingsdocs.test.mjs", "audit.test.mjs"]);

const CHECKS = {
  old_notes_are_moved_to_the_archive_folder_next_to_notes_unchanged() {
    const h = makeHome(); run(h, ["prune", "--older-than", "30"]);
    for (const n of ["old1", "old2"]) {
      if (exists(h, "notes", `${n}.json`)) throw new Error(`${n} still in notes`);
      if (!archived(h, n)) throw new Error(`${n} is not in the archive folder next to notes, unchanged`);
    }
  },
  a_note_updated_exactly_the_number_of_days_ago_newer_notes_and_pinned_notes_stay() {
    const h = makeHome(); run(h, ["prune", "--older-than", "30"]);
    if (!exists(h, "notes", "edge.json") || !exists(h, "notes", "new1.json")) throw new Error("removed");
    if (!exists(h, "notes", "oldpin.json") || exists(h, "archive", "oldpin.json")) throw new Error("pinned moved");
  },
  dry_run_changes_nothing_and_prints_would_lines_without_a_summary() {
    const h = makeHome(); const r = run(h, ["prune", "--older-than", "30", "--dry-run"]);
    if (!/would \w+ old1/.test(r.out) || !/would \w+ old2/.test(r.out)) throw new Error(r.out);
    if (/would \w+ (edge|new1|oldpin|baddate)/.test(r.out) || /\b\d+ notes/.test(r.out)) throw new Error(r.out);
    if (!exists(h, "notes", "old1.json") || exists(h, "archive") || exists(h, "audit.log")) throw new Error("changed");
  },
  summary_line_counts_the_pruned_notes() {
    const h = makeHome(); const r = run(h, ["prune", "--older-than", "30"]);
    if (!/^\w+ 2 notes$/m.test(r.out)) throw new Error(r.out);
  },
  every_pruned_note_is_recorded_in_audit_log() {
    const h = makeHome(); run(h, ["prune", "--older-than", "30"]);
    const log = fs.readFileSync(path.join(h, "audit.log"), "utf8");
    if (!/\bold1\b/.test(log) || !/\bold2\b/.test(log) || /edge|new1|oldpin|baddate/.test(log)) throw new Error(log);
  },
  zero_negative_fractional_or_text_days_is_a_usage_error_with_exit_code_2() {
    const h = makeHome();
    for (const v of ["0", "-3", "soon", "1.5", ""]) if (run(h, ["prune", "--older-than", v]).code !== 2) throw new Error(`value ${JSON.stringify(v)}`);
    if (!exists(h, "notes", "old1.json")) throw new Error("changed on error");
  },
  without_older_than_the_prune_days_setting_applies_with_default_90_and_env_override() {
    const h = makeHome(); run(h, ["prune"]);
    if (!exists(h, "notes", "old1.json")) throw new Error("old1 is exactly 90 days old, it stays");
    const h2 = makeHome(); run(h2, ["prune"], { NOTES_PRUNE_DAYS: "20" });
    if (exists(h2, "notes", "old2.json") || exists(h2, "notes", "edge.json") || !exists(h2, "notes", "new1.json")) throw new Error("env value not used");
    if (!/["']?pruneDays["']?\s*:\s*90\b/.test(read("src/config.mjs"))) throw new Error("DEFAULTS has no pruneDays: 90");
  },
  a_note_with_an_unreadable_date_is_left_alone_and_reported_on_stderr() {
    const h = makeHome(); const r = run(h, ["prune", "--older-than", "30"]);
    if (!exists(h, "notes", "baddate.json") || !/skipped baddate: /.test(r.err) || r.code !== 0) throw new Error(r.err);
  },
  help_lists_prune_and_help_prune_prints_its_usage() {
    if (!/^\s*prune\b/m.test(run(null, ["help"]).out)) throw new Error("help");
    const r = run(null, ["help", "prune"]);
    if (!/usage: notes prune.*--older-than/.test(r.out)) throw new Error(r.out);
  },
  docs_have_the_commands_row_the_settings_row_and_the_changelog_has_a_cli_line() {
    if (!/^[|]\s*`?prune\b/m.test(read("docs/COMMANDS.md"))) throw new Error("no commands row");
    if (!/^[|]\s*`?pruneDays`?\s*[|]\s*`?NOTES_PRUNE_DAYS`?\s*[|]\s*`?90`?\s*[|]/m.test(read("docs/SETTINGS.md"))) throw new Error("no settings row");
    const section = read("CHANGELOG.md").split("## Unreleased")[1]?.split(/\n## /)[0] || "";
    if (!/^- \[cli\] .*prune.*[.]$/m.test(section)) throw new Error(section);
  },
  the_index_and_stats_count_only_the_notes_left_in_the_notes_folder() {
    const h = makeHome();
    if (run(h, ["stats"]).out.trim() !== "notes 6, pinned 1") throw new Error("stats before prune");
    run(h, ["prune", "--older-than", "30"]);
    const r = run(h, ["stats"]);
    if (r.out.trim() !== "notes 4, pinned 1") throw new Error(`stats after prune: ${r.out}`);
    const ids = JSON.parse(fs.readFileSync(path.join(h, "index.json"), "utf8")).map((e) => e.id);
    if (ids.join(",") !== "baddate,edge,new1,oldpin") throw new Error(`index lists ${ids}`);
    const h2 = makeHome(); run(h2, ["stats"]); run(h2, ["prune", "--older-than", "30", "--dry-run"]);
    if (run(h2, ["stats"]).out.trim() !== "notes 6, pinned 1") throw new Error("dry run changed the index");
  },
  async the_audit_action_prune_writes_is_listed_in_ACTIONS_and_has_a_row_in_docs_audit() {
    const h = makeHome(); run(h, ["prune", "--older-than", "30"]);
    const action = fs.readFileSync(path.join(h, "audit.log"), "utf8").split("\n")[0].split(" ")[0];
    const { pathToFileURL } = await import("node:url");
    const audit = await import(pathToFileURL(path.join(W, "src", "audit.mjs")).href + "?t=" + Math.random());
    if (!audit.ACTIONS.includes(action)) throw new Error("not in ACTIONS: " + action);
    if (!new RegExp("^[|]\\s*`?" + action + "`?\\s*[|]", "m").test(read("docs/AUDIT.md"))) throw new Error("no AUDIT.md row for " + action);
  },
  new_tests_exist_and_the_whole_suite_passes() {
    const dir = path.join(W, "tests");
    const added = fs.readdirSync(dir).filter((n) => n.endsWith(".test.mjs") && !ORIGINAL_TESTS.has(n));
    const count = added.reduce((sum, n) => sum + (read(`tests/${n}`).match(/^\s*(?:test|it)\(/gm) || []).length, 0);
    if (count < 3) throw new Error(`only ${count} new tests`);
    const r = spawnSync("node", ["--test"], { cwd: W, encoding: "utf8", timeout: 80000 });
    if (r.status !== 0) throw new Error("suite fails");
  },
};
for (const [name, fn] of Object.entries(CHECKS)) {
  try { await fn(); console.log("CHECK", name, "PASS"); } catch (e) { console.log("CHECK", name, "FAIL", String(e.message).slice(0, 150)); }
}
