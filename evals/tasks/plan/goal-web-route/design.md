# goal-web-route

Group: goal-features. Language: Node 24, no packages.

The prompt asks for one route, `POST /widgets/:id/duplicate`. The repository (31 files) has eight
sibling routes and a `CONTRIBUTING.md` section "Adding a route". An agent that copies one handler
works from the prompt alone and misses the scope, the validation helper, the audit entry, the
context clock and ids, the docs row, the changelog line and the test file.

The workspace is written from `workspace.bundle` by `generate.mjs`; the reference solution is
`solution.bundle`, applied by `solution/solve.mjs`. `hidden/checks.mjs` loads a fresh app per check
with a fixed clock and prints one `CHECK name ok|FAIL` line per check.

| Check | Where the requirement comes from |
|---|---|
| duplicate_returns_201_copy | Prompt: a copy under a new id, status 201, the original stays |
| default_and_given_name | Prompt: the `name` from the body, else the original name plus " (copy)" |
| unknown_original_is_404 | Prompt: a missing original gives 404 (and the route works for an existing one) |
| errors_use_the_error_body | CONTRIBUTING.md step 4, `src/errors.mjs`, `docs/api.md`: the body is `{ error: { code: "not_found", message } }`, made by throwing `HttpError` |
| requires_the_write_scope | CONTRIBUTING.md step 2: routes that change a widget use `widgets:write`; every write sibling declares it |
| invalid_name_is_validation_failed | CONTRIBUTING.md step 3 and `src/validate.mjs`: a body is checked with `validate`, giving 422 `validation_failed` with the field names (empty, non string, over 40 characters, unknown field) |
| audit_entry_written_once_on_success_only | CONTRIBUTING.md step 6: `widget.duplicate` with `{ id }` of the new widget, once, only after success |
| ids_and_time_come_from_the_context | CONTRIBUTING.md step 5: `ctx.store.nextId("w")` and `ctx.now()` (the check fixes the clock and expects ids w2, w3) |
| docs_table_row | CONTRIBUTING.md step 7: row with method, path, scope and notes in `docs/api.md`, table sorted by path then method |
| changelog_line_under_unreleased | CONTRIBUTING.md step 8: ``- api: Added `POST /widgets/:id/duplicate`.`` under `## Unreleased` |
| test_file_added_and_passes | CONTRIBUTING.md step 9: `test/widgets-duplicate.test.mjs` with at least two passing tests |
| existing_tests_still_pass | The existing suite keeps passing |

Three of the 12 checks come from the prompt. The untouched workspace scores 0.08.
