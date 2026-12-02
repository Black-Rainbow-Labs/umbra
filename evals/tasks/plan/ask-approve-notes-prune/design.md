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
