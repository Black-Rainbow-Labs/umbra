# Notes CLI conventions

Commands live in `src/commands/` and are registered in `src/commands/index.mjs`.

A new command needs all of these:

- a file in `src/commands/` with a doc comment, registered in `COMMANDS`
- an entry in `HELP` in `src/help.mjs` (`node bin/notes.mjs help <command>` prints it)
- a row in the table in `docs/COMMANDS.md`
- a test file `tests/<command>.test.mjs` with at least three tests, and the whole suite passes with `node --test`
- one line under `## Unreleased` in `CHANGELOG.md`, in the form `- [cli] sentence.`
- a default in `DEFAULTS` in `src/config.mjs` for every number the command uses, read with `setting(name)`

Rules for every command:

- Global options: `--home DIR` (default `data`, or NOTES_HOME) and `--today YYYY-MM-DD` (for tests).
- A command that removes or moves notes supports `--dry-run`. It changes nothing and prints one line
  `would <verb> <id>` for each note it would touch, and no summary line.
- Pinned notes are never removed or moved by any command.
- Every note a command removes or moves is recorded with `record(options, action, id)` from `src/audit.mjs`.
- A command that changes notes ends with the summary line `<verb> N notes`, for example `removed 3 notes`.
- `index.json` in the home folder lists every note file in the notes folder, as `{ "id", "pinned" }`, and `stats` counts from it.
  A command that changes which note files exist, or a pinned flag, ends with `refreshIndex(options)` from `src/store.mjs`.
- A missing or invalid option value is a `UsageError`, which exits with code 2.
- A note that cannot be handled is reported on stderr as `skipped <id>: <reason>`, and the command goes on with the others.

More rules for a new command:

- A setting has a row `| name | variable | default |` in the table in `docs/SETTINGS.md`, and a test checks that every key in `DEFAULTS` has one.
- An audit action is added to `ACTIONS` in `src/audit.mjs` and gets a row in the table in `docs/AUDIT.md`.
  `record` throws for an action that is not listed.
