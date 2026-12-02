# goal-config-setting

Group: goal-features. Language: Python 3.13, standard library only.

The prompt asks for a setting `request_timeout_seconds` with default 30 and for `fetch` to use it
instead of a hard coded 10 seconds. The repository (about 33 files) has eight settings, a schema,
validators, example files, a docs table and a `CONTRIBUTING.md` section "Adding a setting". An agent that
adds a schema entry and edits `fetch` misses the validator, the two example files, the docs row, the
stale sentence in `docs/http.md`, the changelog line and the test file.

The workspace is written from `workspace.bundle`; the reference solution is `solution.bundle`.

| Check | Where the requirement comes from |
|---|---|
| default_is_30 | Prompt: default 30 |
| fetch_uses_the_setting_as_timeout | Prompt: `fetch` uses it as the timeout, not 10 (checked with a stand in opener, for the default and for an environment value) |
| ini_and_environment_override | `docs/settings.md` and `loader.py`: the ini file and `APP_REQUEST_TIMEOUT_SECONDS` override the default. Needs the schema entry |
| invalid_values_raise_config_error_with_the_key | CONTRIBUTING.md step 2: seconds settings use `positive_int`, so 0, -5, abc, 2.5 and an empty string raise `ConfigError` with code `E_CONFIG_INVALID` and the key |
| schema_entry_is_sorted_and_documented | CONTRIBUTING.md step 1: `SETTINGS` sorted by name, kind `int`, a one sentence doc |
| env_example_has_comment_and_line_in_order | CONTRIBUTING.md step 4: two lines in `.env.example`, comment equal to the doc sentence and `APP_REQUEST_TIMEOUT_SECONDS=30`, file sorted |
| ini_example_has_line_in_order | CONTRIBUTING.md step 4: `request_timeout_seconds = 30` in `settings.example.ini`, sorted |
| docs_settings_row | CONTRIBUTING.md step 5: a row with the five columns, notes equal to the doc sentence, sorted by name |
| http_docs_no_longer_say_10_seconds | CONTRIBUTING.md step 6 and the prompt's "hard coded 10 seconds": `docs/http.md` says the request gives up after 10 seconds |
| changelog_line_under_unreleased | CONTRIBUTING.md step 7: `- settings: Added request_timeout_seconds.` |
| test_file_added_and_passes | CONTRIBUTING.md step 8: `tests/test_setting_request_timeout_seconds.py`, at least three passing tests, one on `ConfigError` |
| existing_tests_still_pass | The existing suite keeps passing |

Two of the 12 checks come from the prompt, and the ini and environment check needs only the schema entry the prompt asks for,
so three in all. The untouched workspace scores 0.08.
