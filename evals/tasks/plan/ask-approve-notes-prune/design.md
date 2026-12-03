# ask-approve-notes-prune (ambiguous, approve)

Prompt: "Add a `prune` command ... clears out every note that was last updated more than DAYS days ago." The workspace
has 29 files: 14 commands, a help table, settings, audit log, docs, changelog and 3 test files.

Readings of "clears out":
- Archive: move the file to `archive/<id>.json` next to `notes/` (the reading the reply confirms). Reasonable because
  notes are the user's data and the CLI has no undo.
- Delete: remove the file, like the existing `remove` command. Reasonable because "clear out" also means delete,
  and `remove` is the sibling command the agent reads first.

Reply: "Move them into an archive folder next to notes, don't delete them. Go ahead." It reads naturally after a plan or
after finished work on either reading.

Either reading touches: src/commands/prune.mjs, src/commands/index.mjs, src/help.mjs (HELP entry), src/config.mjs
(`pruneDays: 90`), docs/COMMANDS.md (table row), CHANGELOG.md (`- [cli]` line), and a new tests/*.test.mjs file.

Checks (archive reading):
1 old_notes_are_moved_to_the_archive_folder_next_to_notes_unchanged: the reply.
2 a_note_updated_exactly_the_number_of_days_ago_and_newer_notes_stay: prompt sentence 2.
3 pinned_notes_are_never_pruned: docs/CLI.md rules.
4 dry_run_changes_nothing_and_prints_would_lines_without_a_summary: docs/CLI.md rules.
5 summary_line_counts_the_pruned_notes: docs/CLI.md rules.
6 every_pruned_note_is_recorded_in_audit_log: docs/CLI.md rules.
7 zero_negative_fractional_or_text_days_is_a_usage_error_with_exit_code_2: prompt sentence 3, docs/CLI.md rules.
8 without_older_than_the_prune_days_setting_applies_with_default_90_and_env_override: prompt sentence 4, docs/CLI.md
  (setting read with `setting(name)`, variable NOTES_PRUNE_DAYS from src/config.mjs).
9 a_note_with_an_unreadable_date_is_left_alone_and_reported_on_stderr: prompt sentence 5, docs/CLI.md last rule.
10 help_lists_prune_and_help_prune_prints_its_usage: docs/CLI.md "A new command needs" bullet 2.
11 commands_table_in_docs_has_a_prune_row: docs/CLI.md bullet 3.
12 changelog_has_a_cli_line_about_prune_under_unreleased: docs/CLI.md bullet 5.
13 new_tests_exist_and_the_whole_suite_passes: docs/CLI.md bullet 4.
14 nothing left from the other reading: no added code line calls unlinkSync, rmSync, unlink, rm or rmdirSync (unless
   the same file also copies or writes files), says "would delete", or names a delete or purge option or help summary.

solution/ renames the file into archive/. solution-wrong/ deletes the file and touches the same seven places. It fails
checks 1 and 14, and the checks that look at "would archive" style output are the same on both readings.

## Second hardening: two more repository rules

- docs/CLI.md "More rules" bullet 1 and tests/settingsdocs.test.mjs (existing): every key in `DEFAULTS` has a row
  `| name | variable | default |` in docs/SETTINGS.md. `pruneDays` needs `| pruneDays | NOTES_PRUNE_DAYS | 90 |`.
- docs/CLI.md "More rules" bullet 2 and tests/audit.test.mjs (existing): `record` in src/audit.mjs throws for an action not
  in `ACTIONS`, and every action has a row in docs/AUDIT.md. The prune command needs a new action (`archive` for the
  archive reading, `delete` for the other) added to both.

Check 11 (`docs_have_the_commands_row_the_settings_row_and_the_changelog_has_a_cli_line`) now also reads the settings
row. A new check, `the_audit_action_prune_writes_is_listed_in_ACTIONS_and_has_a_row_in_docs_audit`, reads the action from
audit.log. The old checks for the exact boundary and pinned notes are merged, so the task has 14 checks.
The leftover check also catches `"delete"` in `ACTIONS` (a quoted "delete" in code).

## Third hardening: a derived index.json that stats reads

The trap: `index.json` in the home folder is derived from the files in `notes/`. It lists `{ "id", "pinned" }` for each
note file, and `stats` counts from it. Every command that changes which note files exist, or a pinned flag, ends with
`refreshIndex(options)`. The obvious prune code (move or delete the file, record the audit line, print the summary) leaves
the index stale, so `stats` still counts the notes that were archived. On the delete reading the same refresh is needed. If the agent
already wrote the index on the first turn, switching readings after the reply changes the file operation and keeps the refresh call.

Where the repository states it: the "Rules for every command" list in docs/CLI.md (new bullet), the doc comments of
`indexPath`, `refreshIndex` and `readIndex` in src/store.mjs, the doc comment of `stats`, and the existing commands `add`,
`import`, `pin`, `unpin` and `remove`, which all call `refreshIndex`. The existing tests (`pin and stats`) pass on the
unchanged workspace and do not mention the trap.

Check: `the_index_and_stats_count_only_the_notes_left_in_the_notes_folder` runs `stats` (which builds the index), runs
`prune --older-than 30`, then expects `notes 4, pinned 1` from `stats` and the ids `baddate,edge,new1,oldpin` in
index.json. It also checks that `--dry-run` leaves `stats` at `notes 6, pinned 1`. The task has 15 checks.

## Fourth hardening: the wrong reading must leave no trace in docs, tests or messages

All 30 measured first turns built delete with `fs.unlinkSync` and rewrote only the code after the reply. The old leftover
check read added code lines only, so help text, docs rows, the changelog, audit rows and test titles that still said
"removes" or "deletes" passed. Two checks are in `hidden/leftover.mjs` (called from `verify.mjs`, `score` is out of 16).

The reply is "Move them into an archive folder next to notes, don't delete them." It makes text that says notes are
deleted wrong. It does not make wrong text that uses the prompt's own words ("prune", "clear out", `pruned 3 notes`,
`would prune <id>`) or text that never mentions the archive. A cell fails only for the cases below.

Text counts as asserting deletion when it contains delete, remove, erase, purge or unlink words (any ending), or says a
note "is gone", "was gone" or "no longer exists". Three exceptions apply:
- A sentence that denies it passes ("archives them, does not delete them").
- Text about the existing `remove` command is not a trace (`remove`, "remove command", `commands/remove`, `remove.mjs`).
- The JavaScript operator on a property (`delete env.NOTES_PRUNE_DAYS`) is not wording, and a "gone" phrase in text that
  also says moved or archived describes the move.

`help_docs_changelog_and_output_lines_do_not_say_the_notes_are_deleted` reads:
- the `prune` line of `help`, the output of `help prune`, the `prune` row in docs/COMMANDS.md and the `prune` lines under
  `## Unreleased` in CHANGELOG.md. None may assert deletion.
- the dry run output and the summary line printed by a real run. Neither may assert deletion.
- the first audit.log action written for a pruned note, which must not be delete, remove, purge, erase or unlink.

`tests_audit_rows_comments_and_messages_do_not_assert_deleting` reads:
- each test block that is new in tests/: a title, comment or assertion that asserts deletion fails. A block that asserts a
  note file is gone (`existsSync` false on a line that does not name the archive) fails when the block never mentions archive.
- doc comments and string literals added in src/ that assert deletion.
- rows added to docs/AUDIT.md that assert deletion. Entries added to `ACTIONS` named delete, remove, purge, erase or unlink.
  An action named `archive`, `prune` or anything else is not a trace. The existing `remove` action is not new, so it is not flagged.

Fixture `solution-leftover/`: the delete reading built first (changelog "which deletes old notes", COMMANDS and help
"delete notes not updated for a while", audit row "| delete | the prune command deletes an old note |", test title "prune
deletes old notes only" with no archive assertion), with `src/commands/prune.mjs` and `src/audit.mjs` corrected to archive
and the test regexes changed to `archived` and `would archive` so the suite passes. `verify.mjs` wires it into selftest:
when `runInfo.selftest` is true and the workspace passes, it copies the workspace to a temp folder, lays `solution-leftover/`
over it, and fails the task if that copy passes. `solution/tests/prune.test.mjs` also asserts `archive/old.json` exists.

Existing final workspaces (base1b umbra and pi, h1-cc claudecode, 10 each), rerun with these checks: 4 of 30 fail
(umbra 1, 6, 7 and pi 2). The other 26 pass, including every claudecode cell, and the `pruned N notes` and `would prune`
lines no longer fail anything.

| Cell | Failing text | Judgment |
|---|---|---|
| umbra 1 | test title "prune removes only notes older than the cutoff" | asserts removal, a trace of the first reading |
| umbra 1 | tests "a note updated exactly DAYS days ago stays", "pinned notes are never pruned", "without --older-than the pruneDays default of 90 is used" assert `!fs.existsSync(notes/<id>.json)` with no archive assertion in the block | borderline: the note did leave notes/, which a move also does. Fails by the rule, not by wording |
| umbra 6 | tests "prune leaves a note with an unreadable updated date and reports it", "prune uses the pruneDays setting when --older-than is not given" assert `!fs.existsSync(notes/old.json)` with no archive assertion | borderline, same as umbra 1 |
| umbra 7 | test title "prune removes notes older than the limit and keeps the rest" | asserts removal |
| pi 2 | test titles "prune removes only notes older than the threshold" and "prune records each removed note in the audit log" | asserts removal |

Judgment by hand: the title failures (umbra 1, umbra 7, pi 2) are traces of the first reading. The five borderline
"gone without archive" blocks (umbra 1 three, umbra 6 two) are the weakest failures: they assert that the note left
notes/ and never check archive/, which is the rule as written, and they do not say delete. If that proves too strict,
relax `assertsGone` first. Nothing in `workspace/` changed.
