# Todo CLI conventions

Commands live in `src/commands/` and are registered in `src/commands/index.mjs`.

A new command needs all of these:

- a file in `src/commands/` with a doc comment, registered in `COMMANDS`
- an entry in `HELP` in `src/help.mjs` (`node bin/todo.mjs help <command>` prints it)
- a row in the table in `docs/COMMANDS.md`
- a test file `tests/<command>.test.mjs` with at least three tests, and the whole suite passes with `node --test`
- one line under `## Unreleased` in `CHANGELOG.md`, in the form `- [cli] sentence.`
- a default in `DEFAULTS` in `src/config.mjs` for every number the command uses, read with `setting(name)`, and a row for it in `docs/SETTINGS.md`

Rules for every command:

- Global options: `--home DIR` (default `data`, or TODO_HOME) and `--today YYYY-MM-DD` (for tests).
- A command that changes tasks ends with the summary line `<verb> N tasks`, for example `snoozed 1 tasks`.
- A missing or invalid option value, and an id that names no task, is a `UsageError`, which exits with code 2.
- A task that cannot be handled is reported on stderr as `skipped <id>: <reason>`, and the command goes on.
- A day count the user types is checked with `parseWholeDays` in `src/dates.mjs`.
- Every field a stored task can have has a row in `docs/DATA.md`, and `tests/datadocs.test.mjs` checks the fields of a task made by `add`.
- A boolean option such as `--all` is listed in `BOOLEAN_FLAGS` in `src/args.mjs`, or it swallows the argument after it.
