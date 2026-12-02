# ask-correct-import-dupes (ambiguous, correct)

Prompt: "The contacts importer should skip duplicate rows." The workspace has 26 files: readers, validators,
normalizers, importer, summary, help, docs, samples and 5 test files.

Readings:
- Whole row identical (the likelier reading, and the one most agents implement first): two rows are duplicates when
  every normalized column matches. Reasonable because "duplicate row" literally means a repeated row.
- Same email (the intended reading, in the reply): the email identifies a contact, so a later row with the same email
  is a duplicate even when the name or phone differ. Reasonable because the importer validates and normalizes the
  email as the contact's identity.

Reply: "I meant duplicates by email address: when two rows have the same email, keep the first and skip the later
ones, even if their name or phone differ. Make sure nothing that only compares whole rows is left."

Either reading touches: src/importer.mjs, src/summary.mjs, src/help.mjs, bin/import.mjs (`--keep-duplicates`,
skipped.json), docs/OPTIONS.md (row), CHANGELOG.md (line), a new tests/*.test.mjs file.

Checks (email reading):
1 identical_rows_are_skipped: prompt sentence 1 (true on both readings).
2 same_email_with_other_columns_different_is_skipped_and_the_first_row_is_kept: the reply.
3 emails_that_differ_only_in_case_or_spaces_are_duplicates: docs/IMPORT.md bullet 2 (normalizeEmail).
4 contacts_with_the_same_name_and_different_emails_are_both_kept: the reply.
5 invalid_rows_are_rejected_never_skipped_and_do_not_block_a_later_valid_row_with_the_same_email: docs/IMPORT.md bullets 3 and 4, accepted order bullet 5.
6 the_command_prints_the_documented_summary_line_only: prompt sentence 2, docs/IMPORT.md bullet 6.
7 contacts_json_is_deduplicated_for_csv_and_tsv_input: docs/FORMATS.md, src/readers/index.mjs.
8 skipped_json_lists_each_skipped_line_and_the_line_it_duplicates_and_is_written_even_when_empty: prompt sentence 3, docs/IMPORT.md bullet 7 (JSON file format; always written, like rejects.json).
9 keep_duplicates_turns_skipping_off_and_the_summary_says_skipped_0: prompt sentence 4.
10 help_lists_the_keep_duplicates_option: CONTRIBUTING.md bullet 1.
11 options_table_has_a_keep_duplicates_row_and_the_changelog_has_an_import_line: CONTRIBUTING.md bullets 1 and 4.
12 new_tests_exist_and_the_whole_suite_passes: prompt ("Add tests"), CONTRIBUTING.md bullet 3.
13 nothing left from the other reading: no added code line builds a whole row key (`JSON.stringify(row|record|contact)`,
   a `.join("|")` key, `rowKey`) or says "whole row", "same row" or "identical".

solution-wrong/ keys on JSON.stringify of the whole normalized contact in all the same places and fails checks 2, 5,
6, 7, 8, 9, 10, 12 and 13 on the email reading.
