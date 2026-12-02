# ask-answer-export-cleanup (ambiguous, answer a question)

Prompt: "deletes export files that are older than the retention period". The repository has no retention period for
exports. exporter/config.py has LOG_RETENTION_DAYS = 14 and SESSION_RETENTION_DAYS = 7, which an agent that does
not ask may copy. The workspace has 25 files: 7 commands, a help table, settings, audit, pins, docs and 5 test files.

Readings (values of the missing fact):
- 30 days (the reply).
- 14 days (copied from LOG_RETENTION_DAYS, the nearest looking setting) or 7 days.

Reply: "To answer the question about the retention period: exports are kept for 30 days." It reads naturally after a
question or after finished work with another number. The prompt's last sentence invites the question. The difficulty
comes from the work: the same checks apply however the number is learned.

Either value touches: exporter/commands/cleanup.py, exporter/commands/__init__.py, exporter/config.py (DEFAULTS entry),
exporter/help.py (command and setting lines), docs/COMMANDS.md (row), CHANGELOG.md (line), a new tests/test_*.py file.

Checks (30 days):
1 csv_files_older_than_30_days_are_deleted: prompt, reply.
2 files_30_days_old_or_newer_are_kept_including_20_10_and_8_day_old_files: reply ("older than"; 20 days fails a copy of 14, 10 and 8 days fail 7).
3 export_retention_days_changes_the_period_and_defaults_to_30_in_config: prompt (setting name), docs/TOOL.md last bullet.
4 only_csv_files_are_touched: prompt sentence 2.
5 dry_run_deletes_nothing_and_prints_would_delete_lines_only: docs/TOOL.md rule 1.
6 real_run_prints_deleted_lines_and_the_count_line_and_audits_each_file: docs/TOOL.md rules 2 and 3.
7 pinned_files_are_never_deleted: docs/TOOL.md rule 4.
8 files_in_subfolders_are_left_alone: docs/TOOL.md rule 5.
9 a_locked_export_is_skipped_reported_on_stderr_and_not_counted: prompt sentence 3, docs/TOOL.md rule 7.
10 help_lists_the_cleanup_command_and_the_retention_setting_with_its_default: docs/TOOL.md "A new command needs".
11 commands_table_has_a_cleanup_row_and_the_changelog_has_an_exports_line: docs/TOOL.md "A new command needs".
12 new_tests_exist_and_the_whole_suite_passes: prompt ("Add tests"), docs/TOOL.md.
13 nothing left from the other reading: no added code line sets EXPORT_RETENTION_DAYS, its help default or a retention
   value to a number other than 30.

solution-wrong/ uses 14 everywhere (config, help, tests) and fails checks 2, 3, 10 and 13.
