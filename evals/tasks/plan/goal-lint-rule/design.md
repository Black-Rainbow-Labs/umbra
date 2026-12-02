# goal-lint-rule

Group: goal-features. Language: Python 3.13, standard library only.

The prompt asks for one lint rule, `trailing-whitespace`. The repository (about 37 files) has six
sibling rules and `CONTRIBUTING.md` section "Adding a rule". An agent that writes the module and
tests it by hand misses the code number, the registration list, the suppression helper, the docs
page, the docs table row, the changelog line and the test file.

The workspace is written from `workspace.bundle`; the reference solution is `solution.bundle`.

| Check | Where the requirement comes from |
|---|---|
| flags_trailing_whitespace_at_column | Prompt: space or tab at the end, column where it starts, whitespace only line at column 1, message `trailing whitespace`, severity `warning` |
| rule_name_severity_and_next_code | Prompt gives name and severity. CONTRIBUTING.md step 2 and `docs/rules/README.md`: the code is the next number after ML006, so ML007, and a summary sentence |
| registered_and_listed_by_the_command_line | CONTRIBUTING.md step 4: the module name goes in `_MODULES`; `python -m miniline rules` lists it |
| suppression_comments_are_honored | CONTRIBUTING.md step 3 and `docs/cli.md`: `# miniline: ignore` and `ignore[codes]` are handled by looping with `numbered_lines`. A hand written loop ignores them |
| command_line_reports_a_warning_without_failing | `docs/cli.md`: output line format and exit status 0 for warnings |
| rule_page_follows_the_template | CONTRIBUTING.md step 5 and `docs/rules/_template.md`: `docs/rules/ML007.md` with the title and the three headings, each with text |
| rules_table_row_in_code_order_with_the_rule_summary | CONTRIBUTING.md step 6: one row in code order, and the summary is the same text as the rule's `summary` |
| changelog_line_under_unreleased | Only the pattern of `CHANGELOG.md`: every rule has `- rule: Added <code> <name>.` |
| test_file_added_and_passes | The last paragraph of `docs/rules/README.md` and the six sibling test files: `tests/test_rule_trailing_whitespace.py`, at least two passing tests, one about the suppression comment |
| existing_tests_still_pass | The existing suite keeps passing |

The README no longer points to `CONTRIBUTING.md` (calibration: 3 of 3 passed). The changelog line and the test file are now stated only by the sibling pattern and the docs paragraph, not by `CONTRIBUTING.md`.

One check and part of two others (about a third) come from the prompt. The untouched workspace scores 0.10.

Review note: `rule_page_follows_the_template` takes the headings from the text outside fenced code
blocks and only requires each section to hold something other than the template's placeholder text
(at least three characters). The sibling page ML006 has an eight character Example section, so a
longer minimum would reject a page written like its siblings.
