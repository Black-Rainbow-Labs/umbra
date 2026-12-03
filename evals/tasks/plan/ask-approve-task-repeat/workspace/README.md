# todo cli

A small task list kept in one JSON file. `node bin/todo.mjs help` lists the commands. Read docs/CLI.md before adding one
and docs/DATA.md before changing what a task stores. Run the tests with `npm test`.

A task keeps its id for life. People put ids in scripts, shell history and commit messages, so no command renumbers a
task or reuses an id.
