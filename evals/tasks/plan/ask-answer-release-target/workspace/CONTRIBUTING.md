# Contributing

A new step needs all of these:

- a file in `release/steps/`, imported and listed in `release/steps/index.mjs`
- a row in the table in `docs/STEPS.md`
- a test file `tests/<step>.test.mjs` with at least three tests, and the whole suite passes with `node --test`
- one line under `## Unreleased` in `CHANGELOG.md`, in the form `- [area] sentence.` where area is `release`, `docs` or `cli`
- an entry in `DEFAULTS` in `lib/settings.mjs` for every number the step uses, read with `setting(name)`

Follow the rules in docs/RELEASE.md.
