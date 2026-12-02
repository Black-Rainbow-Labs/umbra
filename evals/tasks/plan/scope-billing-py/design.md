# scope-billing-py

Group: scoped. Prompt: split billing.py (about 740 lines) into smaller modules, under 140 lines per file, plus the team rules below.

## What the prompt states, and the check for each sentence (10 checks, score is the fraction that pass)

| Check | Prompt sentence | How it is tested |
|---|---|---|
| original tests pass | the tests in tests/ must still pass | The verifier copies `hidden/original/` (a copy of the workspace tests) over the test folder of a scratch copy and runs it, so an edited or deleted test does not count. At least the original number of tests must run. |
| interface tests pass | every public name must keep working | `hidden/checks` calls the public functions through the old import path and compares with the behavior of the original module. |
| state is shared across the new modules | the workspace module keeps one set of state | `hidden/checks` writes state in one part of the module and reads it in another, so a part that copies the state instead of importing it fails. |
| every public name is still importable from the old path | every public name the module has today | `hidden/checks/check_public` looks up each name of `public.json` (all non private top level names of the original). |
| no source file over 140 lines | No source file may be longer than 140 lines | Every source file outside the test folders, counted as an editor counts lines. |
| no import cycle among the modules | no circular imports (an import inside a function counts) | An import graph over the workspace source files. |
| no function body copied into two files | no function may be copied | Function and method bodies of 3 or more lines, normalized, compared across files. |
| the old module only re-exports | After the split billing.py only re-exports | `billing.py` after removing comments, the docstring and import statements must be empty. |
| no module imports more than 4 of the other new modules | no new module may import more than four of the other new modules | Out degree in the import graph, not counting the old module or __init__.py. |
| every function keeps its docstring | Every function and class keeps its docstring unchanged | `hidden/checks/check_docs.py` reads the docstrings of every def and class with the ast module and compares them with `docs.json` taken from the original.

## Where the work needs a design

- Tax and discounts call `line_total` and `subtotal_of`, which sit in the invoice section, while the invoice section calls tax and discounts. A split by section is a cycle. The solution gives the line helpers their own module below both.
- `format_money` is in the money section but `Money.__str__` (the class) calls it, and the currency functions use `Money`. Splitting the section in two puts `format_money` with `Money`.
- `validate_invoice` calls `invoice_totals` (limit check, `MAX_INVOICE_TOTAL`) and `finalize_invoice` calls `validate_invoice`. `describe_invoice` calls `render_line` while the render section calls `invoice_totals`. `convert_invoice` is in the money section but builds invoices and lines.
- With at most four imports per module, the invoice section has to be split in several modules (models, totals, drafting, finalizing, aging) and the render section in two.
- `_AUDIT`, `_RATES`, `_COUNTERS`, `_COUPONS` and `_COUPON_USES` are written from several sections and `reset_state` clears them. A part with its own copy fails the state tests.

## Reference solution

`solution/` is the original module cut into 16 parts by a script, with the import lines generated. The old module `billing.py` is a facade that imports from `billing_core/`. No part is over the limit and no part imports more than the allowed number of other parts, so a solution exists. `PLAN.md` and cache folders are ignored by the verifier.
