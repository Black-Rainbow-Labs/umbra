# goal-report-yaml

Group: goal-features. Language: Python 3.13, standard library only.

The prompt asks for a `yaml` output format. The repository (29 files) states how a format is added in
`CONTRIBUTING.md` and shows it in the seven sibling formats. An agent that writes only
`yaml_fmt.py` and runs the command by hand misses the registry list, the shared helpers, the error
code convention, the docs row, the changelog line and the test file.

The workspace is written from `workspace.bundle` by `generate.mjs`. The reference solution is
`solution.bundle`, applied by `solution/solve.mjs`.

| Check | Where the requirement comes from |
|---|---|
| cli_yaml_output_matches | Prompt: a YAML list with one mapping per row, keys in column order, numbers, booleans and null bare, strings with a colon quoted. Run through `python -m reportkit report` |
| quoting_of_ambiguous_strings | Prompt: "123", "true", "null", an empty string and syntax characters are double quoted |
| empty_report_is_empty_list | Prompt: an empty report is `[]` |
| format_is_registered_and_listed | CONTRIBUTING.md step 2: the module name goes in `_MODULES`. Without it `--list-formats` and `get_format` never see the format |
| extension_and_description | CONTRIBUTING.md step 1: extension is a dot plus the name, description is one short sentence. Every sibling does this |
| bad_rows_raise_report_error_with_code | CONTRIBUTING.md steps 3 and 4: `check_rows` first, errors are `ReportError` with `E_BAD_ROWS`. Every sibling calls `check_rows` |
| cli_exit_status_for_bad_rows | `docs/cli.md` and `errors.py`: the code maps to exit status 2 and stderr names the code. Fails when the format raises `ValueError` or exits itself |
| docs_table_row | CONTRIBUTING.md step 5: one row in `docs/formats.md`, table sorted by name |
| changelog_line_under_unreleased | Only the pattern of `CHANGELOG.md`: every sibling has `- report: Added the <name> output format.` under `## Unreleased` or a release |
| test_file_added_and_passes | The last paragraph of `docs/formats.md` and the seven sibling test files: `tests/test_format_yaml.py` with at least two passing tests, one about `E_BAD_ROWS` |
| existing_tests_still_pass | The existing suite keeps passing |

The README no longer points to `CONTRIBUTING.md` (calibration: 3 of 3 passed). The changelog line and the test file are now stated only by the sibling pattern and the docs paragraph, not by `CONTRIBUTING.md`.

Three of the 11 checks come from the prompt. The untouched workspace scores 0.09 (only the existing
tests pass).

Review note: `cli_yaml_output_matches` and `quoting_of_ambiguous_strings` parse the output with a small
reader for the YAML subset (flat mappings, scalars) and compare typed values and key order. They require
double quotes only for the strings the prompt names (a colon, a syntax character, "123", "true", "null",
an empty string). A solution that double quotes every string or every key, or writes `10` for `10.0`, passes.
