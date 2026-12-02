# Contributing

- A new option gets a row in the table in `docs/OPTIONS.md` and a line in `HELP` in `src/help.mjs`.
- A new output file is written next to `contacts.json` in `bin/import.mjs`.
- New tests go in `tests/<feature>.test.mjs`, at least three for a feature, and the whole suite must pass with
  `node --test`.
- `CHANGELOG.md` gets one line under `## Unreleased` for every change a user can see, in the form
  `- [area] sentence.` where area is `import`, `docs` or `cli`.
- Functions are small and have a doc comment.
