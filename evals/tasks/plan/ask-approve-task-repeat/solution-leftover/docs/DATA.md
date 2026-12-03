# Stored data

Everything is kept in `tasks.json` in the home folder: `{ "nextId": N, "tasks": [...] }`. Ids are assigned by `addTask` in
`src/store.mjs` from `nextId`, which only grows, so an id is never reused.

The weekly report reads the output of `history` and `stats`. It counts what was finished on each day.
A finished task is history. `done` records the finish on the task itself (`status` and `doneOn`), and a finished task is
not edited again, except by `reopen`. A job that is done again by hand is a new task made with `copy`, so each time it was done
has its own record. A repeating task is the exception: `done` records the date in `completions` and leaves the task open.

Every field of a stored task has one row in this table.

| field | meaning |
|---|---|
| id | the number the user types to name the task |
| title | what has to be done |
| due | the due date as YYYY-MM-DD, or null |
| status | `open` or `done` |
| doneOn | the date the task was finished, or null while it is open |
| tags | a list of tag names |
| copiedFrom | the id of the finished task this task was made from by `copy`. Absent on other tasks |
| repeat | the number of days between occurrences of a repeating task. Absent when the task does not repeat |
| completions | the dates a repeating task was marked done. A repeating task stays open, so each completion is kept here |
| repeatOf | the id of the finished task a new task was made from |
