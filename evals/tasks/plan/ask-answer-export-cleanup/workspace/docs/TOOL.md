# Exports tool

Commands are functions in `exporter/commands/`, registered in the `COMMANDS` table.

## Rules for every command

- A command that deletes files supports `--dry-run`: it deletes nothing and prints `would delete <name>` for each file.
- Without `--dry-run` it prints `deleted <name>` for each file, then the line `deleted N files`.
- Every file a command deletes is recorded with `record("delete", path)` from `exporter/audit.py`.
- Names listed in the exports folder's `.pinned` file (read with `exporter.pins.read_pins`) are never deleted.
- Only files directly in the exports folder are considered, not files in subfolders.
- A file's age is the time since its modification time.
- A file a command cannot handle is reported on stderr as `skipped <name>: <reason>`. The command goes on with
  the others and does not count the file.

## A new command needs

- a function with a doc comment in `exporter/commands/`, registered in `COMMANDS`
- an entry in `COMMAND_HELP` in `exporter/help.py`
- a row in the table in `docs/COMMANDS.md`
- a test file `tests/test_<command>.py` with at least three tests, and the whole suite passes with
  `python -m unittest discover -s tests`
- one line under `## Unreleased` in `CHANGELOG.md`, in the form `- [area] sentence.` where area is `exports`, `docs` or `cli`
- a setting for every number it uses: an entry in `DEFAULTS` in `exporter/config.py` (values are strings), read with
  `config.get(name)`, and a line in `SETTINGS_HELP` with its default
