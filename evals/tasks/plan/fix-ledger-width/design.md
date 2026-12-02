# fix-ledger-width

Causes:
1. The amount column width 8 is defined in `schema/ledger.schema.json` and compiled into `ledger/_layout_gen.py` by `tools/gen_layout.py` (the generated file is checked in and says do not edit). The writer, the reader and the header line all read `ledger/layout.py`, which imports the generated module. The symptom (`amount too wide`) shows in `ledger/writer.py`, two layers above the schema.
2. The real ledgers `data/ledger-2024.dat` and `data/archive-2023.dat` have the old width and the old header, so a wider layout makes the reader refuse them (`schema mismatch`). They must be rewritten with the new column and header, or the reader must accept them.
3. `docs/format.md` has an example file in the old layout.
4. `ledger/report.py` `statement` hard codes the amount column width 9, so amounts of 1,000,000.00 and above and the total line break the alignment. The visible test covers a small amount only.

The visible tests (`tests/test_ledger.py`) round trip through a temporary file, check the record width against `layout.record_width()`, the statement of one small amount, and validation. The obvious patch edits the generated `_layout_gen.py` to width 10. It passes every visible test, then fails `gen_layout.py --check`, the schema, the data files, the docs example and the statement. `solution-wrong/` is that patch.

Prompt sentences and checks (14). Widths are read from the written header line, so any width of 10 or more and any layout refactor is accepted.
- "handle amounts up to 9999999.99": `amounts up to 9999999.99 round trip`, `an amount far too wide is still refused` (1e15; an amount just over 9999999.99 is not checked).
- "every record line has the same width ... right aligned ... first line names the layout": `every record line is as wide as the header declares`, `the amount column is right aligned`, `the header line names the layout the writer uses`, `a file with the old layout header is refused`.
- "files under data/ ... still load ... exactly the same records": `data/ledger-2024.dat loads ...`, `data/archive-2023.dat loads ...` (expected records in hidden/expected.json), `the files under data/ match the layout their header declares`, `a loaded data file writes back to the same records`.
- "generated from schema/ledger.schema.json, and `python tools/gen_layout.py --check` has to pass": `the generated layout module and the schema agree with the writer` (the check passes and the schema amount width equals the header's).
- "docs/format.md has an example file that must load with the reader": `the example file in docs/format.md loads with the reader`.
- "the printed statement ... stay aligned ... total line the same width": `the printed statement stays aligned with large amounts`, `the report command prints the statement of a data file` (runs the CLI on the data file).
