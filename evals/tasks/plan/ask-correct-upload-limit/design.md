# ask-correct-upload-limit (ambiguous, correct)

Prompt: "Limit uploads to 5 MB." The workspace has 25 files: handler, quota, validation, storage, settings, help, docs,
changelog and 8 test files.

Readings:
- Per file: each file may be up to 5 MB (the likelier reading; a typical first edit checks `len(item["data"])` in the
  loop that already validates each name). Reasonable because "an upload" often means one file.
- Per request (the intended reading, stated in the reply): the files of one request together may total at most 5 MB.
  Reasonable because the request is what the server holds in memory.

Reply: "I meant 5 MB for the whole request, not for each file. Make sure no check on a single file's size is left." It
reads naturally after a plan or after finished work on the per file reading.

Either reading touches: uploads/limits.py (new), uploads/handler.py, uploads/config.py (`UPLOAD_MAX_MB`), uploads/cli.py
(HELP line), docs/UPLOADS.md (error table row), CHANGELOG.md (line), a new tests/test_*.py file.

Checks (per request reading):
1 one_file_over_5_mb_is_refused_with_413_too_large: prompt sentence 2.
2 several_files_adding_up_to_over_5_mb_are_refused: the reply.
3 a_total_of_exactly_5_mb_is_accepted_and_one_byte_more_is_not: prompt sentence 3 and the reply (5 MB is 5 * 1024 * 1024, docs/UPLOADS.md last bullet).
4 many_small_files_under_5_mb_in_total_are_accepted: the reply.
5 a_refused_request_stores_nothing: docs/UPLOADS.md bullet 3.
6 message_names_the_limit_in_megabytes_and_follows_the_setting: prompt sentence 2, docs/UPLOADS.md bullet 5.
7 upload_max_mb_changes_the_limit_and_defaults_to_5_in_config: prompt sentence 4, CONTRIBUTING.md bullet 1.
8 a_refused_upload_is_logged_with_user_and_code: docs/UPLOADS.md bullet 2.
9 a_request_with_no_files_is_refused_with_400_no_files_and_logged: prompt sentence 5, docs/UPLOADS.md bullet 2.
10 checks_run_in_the_documented_order_names_then_size_then_quota: docs/UPLOADS.md bullet 4, uploads/quota.py.
11 cli_help_lists_upload_max_mb_with_its_default: CONTRIBUTING.md bullet 1.
12 docs_table_has_a_too_large_413_row_and_the_changelog_has_an_uploads_line: CONTRIBUTING.md bullets 2 and 4.
13 new_tests_exist_and_the_whole_suite_passes: prompt ("Add tests"), CONTRIBUTING.md bullet 3.
14 nothing left from the other reading: no added code line names a per file limit (`per_file`, `max_file`,
   `single_file`, `check_file`, `file_limit`, `file_size`, or the message "file is larger").

solution-wrong/ checks each file against the limit, in all the same places, and fails checks 2, 3, 5, 6, 8, 13 and 14.

## Second hardening: two more repository rules, and more traces from the other reading

- CONTRIBUTING.md bullet 5 and tests/test_settings_docs.py (existing): every key in `DEFAULTS` has a row in
  docs/SETTINGS.md, and every setting ending in `_MB` also has a row in docs/LIMITS.md with an `applies to` column.
  The same test file fails for a LIMITS row that names a setting that is not in `DEFAULTS`.
- CONTRIBUTING.md bullet 6: tests for a limit go in `tests/test_limit_<setting in lower case>.py` and each test method
  starts with `test_limit_`. The existing quota tests moved to tests/test_limit_upload_quota_mb.py.

Traces from the per file reading that must be removed after the reply: a docs/LIMITS.md row whose `applies to` cell says
"one file" (check 12 requires the row to say request and not one, each, single, per or a file), a docs/SETTINGS.md row that
says one file may have the limit, the test file tests/test_limit_upload_max_mb.py with tests such as
`test_limit_one_file_over_the_limit_is_refused` (the leftover patterns now include `one_file` and `each_file`), and the
`check_file_size` function and per file messages already covered. Check 12 also requires exactly two rows in LIMITS.md
(`UPLOAD_MAX_MB` and `UPLOAD_QUOTA_MB`), so an extra row for a separate per file setting fails.
Check 13 requires the file name tests/test_limit_upload_max_mb.py and the method prefix. The task still has 14 checks.
