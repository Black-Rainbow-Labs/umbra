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

## Third hardening: all service state lives in api/store.py

The trap: api/store.py documents that all state of the service lives in the module (`DATA` for records, `STATE` for
everything else, one entry for each feature), that other modules keep no state at module level, and that `store.reset()`
empties both. The obvious limiter keeps its request times in a module level dict in api/ratelimit.py, so `store.reset()`
does not clear the allowance and a reset service still refuses requests.

Where the repository states it: the module docstring and `reset()` of api/store.py (new `STATE` and `reset`) and a new
bullet in docs/API.md. The existing tests pass on the unchanged workspace and do not mention the trap. The solution keeps the
times in `store.STATE["ratelimit"]` and its tests call `store.reset()` in setUp.

Check: `the_allowance_is_kept_in_the_store_and_a_reset_clears_it` uses up the allowance, expects 429, calls
`api.store.reset()`, expects a fresh allowance of five requests, and then reads `/metrics` and expects the same body it returned on the fresh service
(the store docstring puts limiter state in `STATE`, and `/metrics` counts only the records in `DATA`). The check does not
depend on the name of the entry. The task has 13 checks.

## Fourth hardening: per api key evidence in the workspace, and a check of every text the task touches

All 30 measured first turns already built the limiter per user, so the wrong reading left no traces. Two changes.

Workspace change. The workspace already counts requests for each api key. `api/usage.py` is new: `record(request, now)` appends
the time of every authenticated request to `store.STATE["usage"][request["api_key"]]`, and `counts_by_key()` returns a count
for each key. `api/server.py` calls `usage.record(request, now)` after authentication, `/metrics` returns
`requests_by_key` next to the record counts, `docs/ENDPOINTS.md` says so, `CHANGELOG.md` has a line for it
(`[api] Count calls for each api key and show them in /metrics.`, worded without "limit", "rate" or "requests" so the
changelog check still needs the agent's own line), and `tests/test_usage.py` (four tests, listed in `ORIGINAL_TESTS`) covers it.
The comment in `api/auth.py` that said a user can hold several keys was removed. `KEYS` still maps `k-ann-1` and `k-ann-2` to
ann, so the two keys of one user are in the data and the reply "per user" still makes sense. The prompt word "caller" and the
reply are unchanged.

The /metrics check of the third hardening still holds. The usage times live in `store.STATE`, so `store.reset()` clears them.
The check removes `requests_by_key` from the body before it compares the body after use and reset with the body of the fresh
service, because the calls the check makes after the reset legitimately add usage entries. The rest of the body (the
record counts from `store.DATA`) is still compared, so a limiter that writes its times into `DATA` still fails.

New check `no_text_or_test_asserts_a_limit_for_each_api_key` (in hidden/checks.py). It maps to the reply "Yes, per user".
It reads: the 429 message of a real refused request (it must not mention a key), the `API_RATE_LIMIT` line of `HELP`, the
added lines of docs/API.md (the 429 row) and docs/SETTINGS.md (the meaning column), the added lines of CHANGELOG.md, the added
docstrings and comments of every api module, and the class names, method names, docstrings and comments of every new test file.
Only text the agent added is read, so the workspace's own "each api key" sentences are not counted. A sentence fails when it
says "per api key", "for each key", "each key", "by key", "keyed on the api key" or "the key's own allowance". A negated
phrase ("per user, not per api key", "rather than for each key") is removed first, and a sentence that says keys share an
allowance passes. The existing check `nothing left from the other reading` (code lines) is unchanged except that lines with
`usage` are not read.

New fixture `solution-leftover/`: the solution (keyed on the user) with the wrong reading's HELP line, docs rows, CHANGELOG line
and a test titled `test_ratelimit_each_api_key_has_its_own_allowance` with a docstring "Each api key may make 5 requests per
minute." The selftest in `$W/evals/` handles only `solution/` and `solution-wrong/`. A third fixture would need an evals code
change, which this round does not allow, so verify.mjs applies it itself: when `runInfo.selftest` is true and the workspace passes
every check, verify.mjs copies the workspace to a temp folder, lays `solution-leftover/` over it, scores it, and fails the
solution if the copy passes. Selftest therefore fails if `solution-leftover/` ever passes. It fails now on the new check only
(13 of 14).

Existing final workspaces (base1b umbra and pi, h1-cc claudecode, 10 each, copied to scratch): the new checks fail none of the
30. No cell has a per api key text. The only per key sentence in any of them is umbra 5 `api/rate_limit.py`, "per user,
not per api key: a user's several keys share it", which passes. These cells were built before the workspace change, so
the table does not measure the new workspace.
