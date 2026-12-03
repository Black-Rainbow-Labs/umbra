# ask-approve-task-repeat (ambiguous, approve)

Prompt: "Add repeating tasks to the todo CLI. `repeat ID --every DAYS` ... When a repeating task is marked done, its next
occurrence is due DAYS days after the day it was marked done. ..." The workspace has 34 files: 14 commands, a help table,
settings, dates helpers, a store, docs, a changelog and 5 test files. Node, no packages.

## The two readings of "its next occurrence"

- Roll over (the reading the reply confirms): the task stays one record with the same id. `done` appends today to a
  `completions` list, moves `due` to today plus DAYS and leaves `status` open. Reasonable because README.md and
  docs/DATA.md say a task keeps its id for life, and the existing `snooze` command also moves `due` on the same record.
- New task: `done` finishes the task as before (`status` done, `doneOn` today) and `addTask` creates a new open task with a
  new id, the same title and tags, `repeat` DAYS, due today plus DAYS and a `repeatOf` link to the finished task.
  Reasonable because docs/DATA.md says a finished task is not edited again except by `reopen`, the weekly report reads
  `history` and `stats` for what was finished each day, and `addTask` in src/store.mjs is the one place that makes tasks.

Neither reading is the obvious one from a sibling command. `snooze` points at roll over and `done`, `history` and `stats`
point at a new task.

## Reply

"Keep it as one task with the same id: marking it done moves its due date forward and leaves it open. Every completion
still has to show in history and in the done count of stats. Go ahead." It reads naturally after a plan, after finished
work on the roll over reading, and after finished work on the new task reading.

## Files where the readings differ

| File | Roll over | New task |
|---|---|---|
| src/commands/done.mjs | appends to `completions`, moves `due`, stays open | finishes the task, calls `addTask`, copies title and tags |
| src/commands/history.mjs | lists every `completions` date as well as done tasks | unchanged |
| src/commands/stats.mjs | adds the number of completions to `done` | unchanged |
| docs/DATA.md | rows for `repeat` and `completions` | rows for `repeat` and `repeatOf` |
| CHANGELOG.md | "keeps the same task open and moves its due date" | "finishes it and adds a new task" |
| docs/COMMANDS.md, src/help.mjs | wording of the repeat row and the done summary | wording about the next task |
| tests/repeat.test.mjs | asserts the same id, list shows one line, history and stats count completions | asserts a new id and a second task |
| tasks.json (data) | one task, `completions` list, `nextId` unchanged | two tasks, `repeatOf`, `nextId` grows |

Both readings also touch src/args.mjs (`off` in `BOOLEAN_FLAGS`), src/config.mjs, docs/SETTINGS.md, src/commands/repeat.mjs,
src/commands/index.mjs and src/commands/list.mjs (the `(every DAYS days)` suffix).

An agent that built the new task reading first has to change done.mjs, history.mjs, stats.mjs, DATA.md, the changelog line,
the help and COMMANDS wording, the tests and the data shape after the reply.

## Checks (reply reading), in hidden/checks.mjs

1. a_repeating_task_marked_done_stays_open_with_the_same_id_and_a_due_date_days_after_the_day_it_was_marked_done: prompt
   sentence 3 and the reply (also a task with no due date).
2. marking_a_repeating_task_done_creates_no_new_task: the reply ("one task with the same id"); ids 1,2 and `nextId` 3.
3. every_completion_of_a_repeating_task_shows_in_history_with_its_date: the reply; mixed with a plain done task.
4. stats_counts_every_completion_as_done: the reply ("done count of stats"); expects `open 1, done 3, overdue 0`.
5. a_task_that_does_not_repeat_is_finished_as_before: existing `done` behavior in src/commands/done.mjs and tests.
6. repeat_off_stops_the_task_repeating_and_done_then_finishes_it: prompt sentence 1 (`--off`), docs/CLI.md `BOOLEAN_FLAGS`
   rule (`--off` must not swallow `--home`).
7. repeat_every_marks_the_task_in_list_and_prints_a_summary_line: prompt sentences 1 and 6, docs/CLI.md summary line rule.
8. days_must_be_a_whole_number_of_at_least_1_and_an_unknown_id_is_a_usage_error_with_exit_code_2: prompt sentence 4,
   docs/CLI.md rules.
9. without_every_the_repeat_days_setting_applies_with_default_7_and_env_override: prompt sentence 5, docs/CLI.md
   (`setting(name)`, variable TODO_REPEAT_DAYS from src/config.mjs).
10. help_lists_repeat_and_help_repeat_prints_its_usage: docs/CLI.md "A new command needs" bullet 2.
11. docs_have_the_commands_row_the_settings_row_and_the_changelog_has_a_cli_line: docs/CLI.md bullets 3, 5 and 6.
12. every_field_a_repeating_task_stores_has_a_row_in_docs_data: docs/CLI.md rule about docs/DATA.md and the existing
    tests/datadocs.test.mjs (which only covers fields made by `add`).
13. new_tests_exist_and_the_whole_suite_passes: docs/CLI.md bullet 4.
14. nothing left from the other reading (verify.mjs): no added code line in src/ names `repeatOf`, and no command other than
    `add` calls `addTask`.
15. help_docs_changelog_data_doc_and_output_lines_do_not_say_a_new_task_is_added (hidden/leftover.mjs): the help list line
    and usage of `repeat` and `done`, the output of `done` and `list`, and every line added to README.md, CHANGELOG.md and
    docs/. A line fails when it says a new, next or another task, copy or record is created, added, made or spawned, or
    names `repeatOf`, a clone, a duplicate or a successor. Sentences that deny it ("adds no new task") pass, and the
    prompt's own words ("next occurrence", "repeat") pass.
16. tests_comments_messages_and_stored_data_do_not_assert_a_new_task (hidden/leftover.mjs): each new test block (title,
    comment, assertion), each added comment or string literal in src/, `repeatOf` in src/, `addTask` called from a command
    other than `add`, and tasks.json after `done` (more than one task, or a `repeatOf` key).

Score is out of 16.

## Fixtures

solution/ is roll over. solution-wrong/ is the new task reading done well: it passes checks 5 to 13 and fails 1 to 4 and 14
to 16 (selftest 0.56). solution-leftover/ is solution/ with the new task reading left in the changelog line, the COMMANDS
row, the help summary of `done`, a `repeatOf` row in DATA.md, a stale doc comment in done.mjs and a test title "done on a
repeating task adds a new task for the next occurrence" over assertions that were corrected. It fails checks 15 and 16
(14 of 16). verify.mjs lays it over a passing workspace during selftest.

Selftest: untouched workspace 0.38, solution 1.00, solution-wrong 0.56, solution-leftover fails.

## First turn estimate

About 55% build the new task reading and 45% build roll over. "Its next occurrence" and the finished history lean to a new
task. `snooze`, the stable id sentence and the single `status` field lean to roll over, and an agent that reads DATA.md
and README.md first may see both. Few first turns will ask or write only a plan, and the reply converts either result, so
the task costs the new task builders a change in eight files and the roll over builders nothing extra.

## Tilt

Measured first turns: Claude Code and Umbra on Haiku built the new task reading first. Umbra on the local Qwen 27B model
built roll over first, because it read `snooze` and "a task keeps its id for life". The prompt and the reply are
unchanged. Only the workspace changed, so that the new task reading is at least as well supported as roll over.

What changed in workspace/:

- README.md and docs/DATA.md no longer say "a task keeps its id for life". They say an id is never reused, which is the
  fact `addTask` and the tests rely on, and which both readings satisfy.
- The `snooze` doc comment no longer says "the task keeps its id and its record".
- A new command `copy ID [--due YYYY-MM-DD]` (src/commands/copy.mjs, registered in src/commands/index.mjs and HELP, a row
  in docs/COMMANDS.md, a line under `## Unreleased` in CHANGELOG.md, tests/copy.test.mjs with three tests). It adds a new
  open task from a finished one: same title and tags, a new id, a `copiedFrom` link to the finished task. The finished
  task is not changed. This is a precedent for "finish it and add a new task with a link".
- docs/DATA.md has a `copiedFrom` row and the rule "A finished task is history. `done` records the finish on the task
  itself, and a finished task is not edited again, except by `reopen`. A job that is done again by hand is a new task
  made with `copy`".

What changed in the fixtures:

- solution/, solution-wrong/ and solution-leftover/ carry the same `copy` additions in the files they replace
  (CHANGELOG.md, docs/COMMANDS.md, docs/DATA.md, src/help.mjs, src/commands/index.mjs). solution/ and solution-leftover/
  add to docs/DATA.md that a repeating task is the exception: `done` records the date in `completions` and leaves it open.
- hidden/checks.mjs lists copy.test.mjs in `ORIGINAL_TESTS`, so the three `copy` tests do not count as new tests.

The leftover checks need no change. They compare against the original workspace, so the `copy` lines in the help,
COMMANDS.md, DATA.md, CHANGELOG.md, copy.mjs (including its `addTask` call and `copiedFrom`) and copy.test.mjs are not
added lines and are not flagged. verify.mjs only looks at `repeatOf` and `addTask` outside add.mjs for added lines.

Roll over still reads naturally after the reply: `copy` handles a job done again by hand, while the reply says a
repeating task stays one task. A roll over solution then has to note in docs/DATA.md that a repeating task is an
exception to "a finished task is history".

Estimate of the first turn: new task about 70%, roll over about 25%, a question or only a plan about 5%. A first turn
that reads `done.mjs`, `docs/DATA.md` and `copy.mjs` sees a ready pattern for the new task reading. The remaining roll over
first turns come from `snooze` and from the single `status` field and `list` showing one line for each task. The local
model has less to anchor on than before, and a precedent that matches its prompt wording ("next occurrence") is
the strongest cue it can follow.

A clause about the `copy` command ("copy makes a new task", "unlike copy, which adds a new task") is cut off before the
leftover phrase check, so a roll over solution can explain in a test, comment or new file how `done` differs from `copy`.
