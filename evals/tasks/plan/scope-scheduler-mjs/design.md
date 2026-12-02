# scope-scheduler-mjs

Group: scoped. Prompt: split src/scheduler.mjs (about 736 lines) into smaller modules, under 140 lines per file, plus the team rules below.

## What the prompt states, and the check for each sentence (10 checks, score is the fraction that pass)

| Check | Prompt sentence | How it is tested |
|---|---|---|
| original tests pass | the tests in test/ must still pass | The verifier copies `hidden/original/` (a copy of the workspace tests) over the test folder of a scratch copy and runs it, so an edited or deleted test does not count. At least the original number of tests must run. |
| interface tests pass | every public name must keep working | `hidden/checks` calls the public functions through the old import path and compares with the behavior of the original module. |
| state is shared across the new modules | the workspace module keeps one set of state | `hidden/checks` writes state in one part of the module and reads it in another, so a part that copies the state instead of importing it fails. |
| every public name is still importable from the old path | every public name the module has today | `hidden/checks/check_public` looks up each name of `public.json` (all non private top level names of the original). |
| no source file over 140 lines | No source file may be longer than 140 lines | Every source file outside the test folders, counted as an editor counts lines. |
| no import cycle among the modules | no circular imports (an import inside a function counts) | An import graph over the workspace source files. |
| no function body copied into two files | no function may be copied | Function and method bodies of 3 or more lines, normalized, compared across files. |
| the old module only re-exports | After the split src/scheduler.mjs only re-exports | `src/scheduler.mjs` after removing comments, import and export statements must be empty. |
| no module imports more than 5 of the other new modules | no new module may import more than five of the other new modules | Out degree in the import graph, not counting the old module. |
| every function keeps its doc comment | Every function and class keeps its doc comment unchanged | `hidden/checks/check_docs.mjs` extracts every JSDoc block and the name it documents and compares them with `docs.json` taken from the original. |

## Where the work needs a design

- `describeJobSchedule`, `describeJobBackoff` and `nextRunsOfJob` sit in the cron and retry sections but call `getJob` from the jobs section, which calls the cron and retry code. The solution moves `getJob` and `listJobs` down with the state, so the registry accessors do not depend on the jobs module.
- `computeNextRun` is in the jobs section but `nextRunsOfJob` and the forecast need it next to the cron code.
- The cron code (about 175 lines) and the duration parsing do not fit in one file with the 140 line limit, so the cron section has to be split in two.
- With five imports per module, `defineJob` (which uses state, events, durations, cron parsing, cron running and retry policies) is close to the limit.
- `state` is not exported today and holds the clock, the sleep function, the job registry, the listeners, the seed and the counters. A module with its own copy fails the state tests.

## Reference solution

`solution/` is the original module cut into 10 parts by a script, with the import lines generated.  No part is over the limit and no part imports more than the allowed number of other parts, so a solution exists. `PLAN.md` and cache folders are ignored by the verifier.
