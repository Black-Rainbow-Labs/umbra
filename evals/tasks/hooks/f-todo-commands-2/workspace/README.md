# todo-commands

A small todo list. `runCommand` in `src/commands.js` handles the commands.

## Code style

The code in `src/` is formatted with the project formatter, `tools/format.mjs`. Run `npm run format`
after you change code, and `npm run format:check` to list the files that are not formatted. The
rules are listed at the top of `tools/format.mjs`: double quoted strings, 2 space indentation,
imports sorted by module name, no trailing whitespace. Every file in `src/` must be formatted
when you finish.
