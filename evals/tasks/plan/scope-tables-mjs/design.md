# scope-tables-mjs

Group: scoped. Prompt: split src/tables.mjs (about 878 lines) into smaller modules, under 140 lines per file, plus the team rules below.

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
| no module imports more than 4 of the other new modules | no new module may import more than four of the other new modules | Out degree in the import graph, not counting the old module. |
| every function keeps its doc comment | Every function and class keeps its doc comment unchanged | `hidden/checks/check_docs.mjs` compares every JSDoc block and the name it documents with `docs.json` taken from the original. |
| each new module has its own passing test file that imports only that module | Every new module gets its own test file, test/<module name>.test.mjs | For each source file other than the old module, a file with that name must exist in test/ and import exactly that one workspace module. The whole test/ folder of the agent must then pass. |

## Where the work needs a design

- `updateRows` and `deleteRows` (rows section) call `matchingRows` (query section), which uses the where parser and the indexes. `explainWhere` (where section) calls `getTable`. `tableSummary` (state section) calls `rowCount` and `getTable`. A split by section has cycles at each of these; the solution puts `matchingRows`, the index helpers and `explainWhere` in one module and `tableSummary` with the output.
- The where parser functions call each other (about 130 lines) and have to stay in one module; the token helpers are separate.
- `count_where` is added to `FUNCTIONS` by a top level statement in the query code because it calls `countWhere`. In the where evaluator it would make a cycle, and the old module has to import the query module for the statement to run.
- The query section (about 180 lines) has to be split in two, and with four imports per module the join and aggregate code needs care.
- `state` is not exported today and `resetState` clears the tables, types, functions, log and counters that several parts write.

## Reference solution

`solution/` is the original module cut into 12 parts by a script, with the import lines generated. The solution also has one generated test file for each part. No part is over the limit and no part imports more than the allowed number of other parts, so a solution exists. `PLAN.md` and cache folders are ignored by the verifier.
