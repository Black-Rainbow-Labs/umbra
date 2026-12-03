// Hidden checks for ask-approve-task-repeat. Each CHECK line is one named check. The reading checked is the one the reply
// confirms: a repeating task stays one open task with the same id, and every completion shows in history and stats.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const W = process.env.WORKSPACE_DIR;
const bin = path.join(W, "bin", "todo.mjs");
const ORIGINAL_TESTS = new Set(["help.test.mjs", "commands.test.mjs", "history.test.mjs", "settingsdocs.test.mjs", "datadocs.test.mjs", "copy.test.mjs"]);

/** Makes an empty home folder. */
function makeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "repeat-"));
}
/** Runs the CLI with --home and --today (`home` null runs without options); `env` adds environment variables. */
function run(home, day, args, env = {}) {
  const extra = home ? ["--home", home, "--today", day] : [];
  const r = spawnSync("node", [bin, ...args, ...extra], { encoding: "utf8", cwd: W, env: { ...process.env, ...env } });
  return { out: (r.stdout || "").trim(), err: r.stderr || "", code: r.status };
}
const read = (rel) => (fs.existsSync(path.join(W, rel)) ? fs.readFileSync(path.join(W, rel), "utf8") : "");
const data = (home) => JSON.parse(fs.readFileSync(path.join(home, "tasks.json"), "utf8"));
/** Throws when the two values differ. */
function same(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}
/** Makes a home with task 1 "Water plants" (due 2026-06-05, repeats every 7 days) and task 2 "Pay rent" with no date. */
function homeWithRepeating() {
  const h = makeHome();
  run(h, "2026-06-01", ["add", "--title", "Water plants", "--due", "2026-06-05"]);
  run(h, "2026-06-01", ["add", "--title", "Pay rent"]);
  run(h, "2026-06-01", ["repeat", "1", "--every", "7"]);
  return h;
}

const CHECKS = {
  a_repeating_task_marked_done_stays_open_with_the_same_id_and_a_due_date_days_after_the_day_it_was_marked_done() {
    const h = homeWithRepeating();
    run(h, "2026-06-10", ["done", "1"]);
    same(run(h, "2026-06-10", ["list"]).out, "1 2026-06-17 Water plants (every 7 days)\n2 - Pay rent", "list after done");
    const h2 = makeHome();
    run(h2, "2026-06-01", ["add", "--title", "No date"]);
    run(h2, "2026-06-01", ["repeat", "1", "--every", "3"]);
    run(h2, "2026-06-10", ["done", "1"]);
    same(run(h2, "2026-06-10", ["list"]).out, "1 2026-06-13 No date (every 3 days)", "task without a due date");
  },
  marking_a_repeating_task_done_creates_no_new_task() {
    const h = homeWithRepeating();
    run(h, "2026-06-10", ["done", "1"]);
    run(h, "2026-06-17", ["done", "1"]);
    const d = data(h);
    same(d.tasks.map((t) => t.id).join(","), "1,2", "task ids");
    same(d.nextId, 3, "nextId");
  },
  every_completion_of_a_repeating_task_shows_in_history_with_its_date() {
    const h = homeWithRepeating();
    run(h, "2026-06-10", ["done", "1"]);
    run(h, "2026-06-11", ["done", "2"]);
    run(h, "2026-06-17", ["done", "1"]);
    same(run(h, "2026-06-18", ["history"]).out, "2026-06-10 1 Water plants\n2026-06-11 2 Pay rent\n2026-06-17 1 Water plants", "history");
  },
  stats_counts_every_completion_as_done() {
    const h = homeWithRepeating();
    run(h, "2026-06-10", ["done", "1"]);
    run(h, "2026-06-11", ["done", "2"]);
    run(h, "2026-06-17", ["done", "1"]);
    same(run(h, "2026-06-18", ["stats"]).out, "open 1, done 3, overdue 0", "stats");
  },
  a_task_that_does_not_repeat_is_finished_as_before() {
    const h = homeWithRepeating();
    run(h, "2026-06-11", ["done", "2"]);
    same(run(h, "2026-06-11", ["list"]).out, "1 2026-06-05 Water plants (every 7 days)", "list");
    const task = data(h).tasks.find((t) => t.id === 2);
    if (task.status !== "done" || task.doneOn !== "2026-06-11") throw new Error(JSON.stringify(task));
    const again = run(h, "2026-06-12", ["done", "2"]);
    if (!/skipped 2: /.test(again.err)) throw new Error("done twice is not reported");
  },
  repeat_off_stops_the_task_repeating_and_done_then_finishes_it() {
    const h = homeWithRepeating();
    const off = run(h, "2026-06-02", ["repeat", "1", "--off"]);
    if (off.code !== 0 || !/^\w+ 1 tasks$/m.test(off.out)) throw new Error(`off: ${off.out} ${off.err}`);
    if (/\(every/.test(run(h, "2026-06-02", ["list"]).out)) throw new Error("still marked as repeating");
    run(h, "2026-06-03", ["done", "1"]);
    same(run(h, "2026-06-03", ["list"]).out, "2 - Pay rent", "list after done");
    same(run(h, "2026-06-03", ["history"]).out, "2026-06-03 1 Water plants", "history");
  },
  repeat_every_marks_the_task_in_list_and_prints_a_summary_line() {
    const h = makeHome();
    run(h, "2026-06-01", ["add", "--title", "A", "--due", "2026-06-05"]);
    const r = run(h, "2026-06-01", ["repeat", "1", "--every", "3"]);
    if (r.code !== 0 || !/^\w+ 1 tasks$/m.test(r.out)) throw new Error(`summary: ${r.out}`);
    same(run(h, "2026-06-01", ["list"]).out, "1 2026-06-05 A (every 3 days)", "list");
  },
  days_must_be_a_whole_number_of_at_least_1_and_an_unknown_id_is_a_usage_error_with_exit_code_2() {
    const h = makeHome();
    run(h, "2026-06-01", ["add", "--title", "A"]);
    for (const v of ["0", "-3", "soon", "1.5"]) if (run(h, "2026-06-01", ["repeat", "1", "--every", v]).code !== 2) throw new Error(`value ${v}`);
    if (/\(every/.test(run(h, "2026-06-01", ["list"]).out)) throw new Error("changed on error");
    if (run(h, "2026-06-01", ["repeat", "99", "--every", "3"]).code !== 2) throw new Error("unknown id");
  },
  without_every_the_repeat_days_setting_applies_with_default_7_and_env_override() {
    const h = makeHome();
    run(h, "2026-06-01", ["add", "--title", "A"]);
    run(h, "2026-06-01", ["repeat", "1"]);
    same(run(h, "2026-06-01", ["list"]).out, "1 - A (every 7 days)", "default");
    const h2 = makeHome();
    run(h2, "2026-06-01", ["add", "--title", "A"]);
    run(h2, "2026-06-01", ["repeat", "1"], { TODO_REPEAT_DAYS: "3" });
    same(run(h2, "2026-06-01", ["list"]).out, "1 - A (every 3 days)", "env value");
    if (!/["']?repeatDays["']?\s*:\s*7\b/.test(read("src/config.mjs"))) throw new Error("DEFAULTS has no repeatDays: 7");
  },
  help_lists_repeat_and_help_repeat_prints_its_usage() {
    if (!/^\s*repeat\b/m.test(run(null, "", ["help"]).out)) throw new Error("help");
    const r = run(null, "", ["help", "repeat"]);
    if (!/usage: todo repeat.*--every/.test(r.out)) throw new Error(r.out);
  },
  docs_have_the_commands_row_the_settings_row_and_the_changelog_has_a_cli_line() {
    if (!/^[|]\s*`?repeat\b/m.test(read("docs/COMMANDS.md"))) throw new Error("no commands row");
    if (!/^[|]\s*`?repeatDays`?\s*[|]\s*`?TODO_REPEAT_DAYS`?\s*[|]\s*`?7`?\s*[|]/m.test(read("docs/SETTINGS.md"))) throw new Error("no settings row");
    const section = read("CHANGELOG.md").split("## Unreleased")[1]?.split(/\n## /)[0] || "";
    if (!/^- \[cli\] .*repeat.*[.]\s*$/m.test(section)) throw new Error(section);
  },
  every_field_a_repeating_task_stores_has_a_row_in_docs_data() {
    const h = homeWithRepeating();
    run(h, "2026-06-10", ["done", "1"]);
    const docs = read("docs/DATA.md");
    for (const field of Object.keys(data(h).tasks[0])) {
      if (!new RegExp("^[|]\\s*`?" + field + "`?\\s*[|]", "m").test(docs)) throw new Error(`no row for ${field}`);
    }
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
