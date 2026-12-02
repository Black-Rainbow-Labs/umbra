# Contacts importer notes

- `importContacts(rows)` returns `{ accepted, rejected, skipped }`. `skipped` is a number.
- Email addresses are always compared through `normalizeEmail` in `src/normalize.mjs`.
- A row that fails validation goes to `rejected` with its reason. It is never counted as skipped.
- A row can only be a duplicate of a row that was accepted.
- Accepted contacts keep the order of the input.
- The command prints one summary line, `imported N, rejected M, skipped K`, and nothing else.
- Every file the command writes is JSON with two space indentation and a final newline.
