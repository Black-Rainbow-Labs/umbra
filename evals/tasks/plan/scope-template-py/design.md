# scope-template-py

Group: scoped. Prompt: split tmpl.py (about 1060 lines) into smaller modules, under 150 lines per file, plus the team rules below.

## What the prompt states, and the check for each sentence (10 checks, score is the fraction that pass)

| Check | Prompt sentence | How it is tested |
|---|---|---|
| original tests pass | the tests in tests/ must still pass | The verifier copies `hidden/original/` (a copy of the workspace tests) over the test folder of a scratch copy and runs it, so an edited or deleted test does not count. At least the original number of tests must run. |
| interface tests pass | every public name must keep working | `hidden/checks` calls the public functions through the old import path and compares with the behavior of the original module. |
| state is shared across the new modules | the workspace module keeps one set of state | `hidden/checks` writes state in one part of the module and reads it in another, so a part that copies the state instead of importing it fails. |
| every public name is still importable from the old path | every public name the module has today | `hidden/checks/check_public` looks up each name of `public.json` (all non private top level names of the original). |
| no source file over 150 lines | No source file may be longer than 150 lines | Every source file outside the test folders, counted as an editor counts lines. |
| no import cycle among the modules | no circular imports (an import inside a function counts) | An import graph over the workspace source files. |
| no function body copied into two files | no function may be copied | Function and method bodies of 3 or more lines, normalized, compared across files. |
| no module imports more than 4 of the other new modules | no new module may import more than four of the other new modules | Out degree in the import graph, not counting the old module or __init__.py. |
| every function keeps its docstring | Every function and class keeps its docstring unchanged | `hidden/checks/check_docs.py` compares the docstrings (ast) with `docs.json` taken from the original. |
| each new module has its own passing test file that imports only that module | Every new module gets its own test file, tests/test_<module name>.py | For each source file other than the old module and __init__.py, a file with that name must exist in tests/ and import exactly that one workspace module. The whole tests/ folder of the agent must then pass. |

## Where the work needs a design

- `eval_expr` calls macros inside expressions (`{{ m(1) }}`) and the macro body is rendered by the renderer, which calls `eval_expr`. The evaluator and renderer cannot be split without a design change: the solution adds `Context.macro_caller`, set by `new_context` next to the render functions.
- `render_include` (renderer) calls `compile_template`, which sits with the public render functions that call the renderer. The solution gives the cache its own module.
- `preload_templates` sits in the state section but calls `compile_template`, which uses the state. The `render` filter calls `render_string`, so that filter has to be in a module above the public API, and filters register themselves with a decorator on import.
- The expression grammar functions call each other and are about 130 lines; the section has to be cut so that group stays whole.
- With 150 lines per file and four imports per module, the filters (about 370 lines) and the grammar have to be divided with care.
- `_FILTERS`, `_TEMPLATES`, `_CACHE` and `_STATS` are touched from the parser, the renderer and the public functions.

## Reference solution

`solution/` is the original module cut into 17 parts by a script, with the import lines generated. The solution also has one generated test file for each part. No part is over the limit and no part imports more than the allowed number of other parts, so a solution exists. `PLAN.md` and cache folders are ignored by the verifier.
