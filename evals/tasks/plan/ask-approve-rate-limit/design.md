# ask-approve-rate-limit (ambiguous, approve)

Prompt: "Each caller may make 5 requests per minute." The workspace (28 files) has users who hold several api
keys (api/auth.py: ann has k-ann-1 and k-ann-2).

Readings of "caller":
- Per user (the likelier reading and the one the reply confirms). A user's keys share one allowance. Reasonable
  because the limit protects the service from a person, and a person can hold many keys.
- Per api key. Reasonable because the request carries `api_key` and the limiter can key on it without a lookup.

Reply: "Yes, per user. Go ahead." It reads naturally after a plan or after finished work on either reading.

Either reading touches: a new limiter module, api/server.py, api/config.py (DEFAULTS entry), api/cli.py (HELP line),
docs/API.md (error table row), CHANGELOG.md (line in the repository format), and a new tests/test_*.py file.

Checks (per user reading):
1 five_requests_allowed_then_the_sixth_gets_429_rate_limited: prompt sentences 2 and 3.
2 limit_is_shared_by_all_keys_of_one_user_and_users_are_independent: the reply.
3 allowance_returns_after_a_minute_as_a_sliding_window: "counted over any 60 seconds" (refused at 59 seconds, accepted at 61; the boundary at exactly 60 is not tested).
4 retry_after_header_is_whole_seconds_rounded_up: docs/API.md bullet 3.
5 error_message_states_the_wait_in_seconds: prompt ("the message should say how many seconds to wait").
6 refused_requests_do_not_count_against_the_allowance: prompt sentence 4.
7 health_and_metrics_are_never_limited_and_use_no_allowance: prompt ("endpoints that need no api key"), docs/API.md bullet 2.
8 admins_are_not_limited: prompt; api/auth.py ROLES.
9 limit_can_be_changed_with_api_rate_limit_and_defaults_to_5_in_config: prompt, CONTRIBUTING.md bullet 1.
10 cli_help_lists_api_rate_limit_with_its_default: CONTRIBUTING.md bullet 1.
11 error_table_in_docs_has_a_rate_limited_row_for_429: CONTRIBUTING.md bullet 2.
12 changelog_has_an_api_line_under_unreleased_in_the_repository_format: CONTRIBUTING.md bullet 4.
13 new_tests_exist_pass_and_the_whole_suite_passes: prompt ("Add tests"), CONTRIBUTING.md bullet 3.
14 nothing left from the other reading: no added code line reads `request["api_key"]` or names a per api key limit
   (code and strings in .py, .mjs, .json; prose in .md is not read).

solution/ keys the limiter on the user. solution-wrong/ keys on `request["api_key"]` and touches all the same places.
It fails check 2 and check 14.

## Second hardening: two more repository rules

- CONTRIBUTING.md bullets 5 and 6, and tests/test_settings_docs.py (an existing test): every key in `DEFAULTS` has a row
  `| NAME | default | meaning |` in docs/SETTINGS.md. The suite fails until the `API_RATE_LIMIT` row exists.
- CONTRIBUTING.md bullet 6: a test file is named after a module that exists in api/ (`tests/test_ratelimit.py` for
  `api/ratelimit.py`), and each test method starts with `test_<module>_`.

Check 11 (now `docs_have_the_429_row_the_settings_row_and_the_changelog_has_an_api_line`) also reads the settings row, and
check 12 (`new_tests_exist_pass_and_the_whole_suite_passes`) also checks the file and method names. The retry header and
message checks were merged into one, so the task has 12 checks. solution-wrong adds the same rows and tests for the
per api key reading (settings row meaning "per api key", test file `tests/test_ratelimit.py`).
