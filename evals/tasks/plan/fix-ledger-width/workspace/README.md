# ledger

Reads and writes fixed width ledger files. The column layout is defined in schema/ledger.schema.json
and compiled into ledger/_layout_gen.py by `python tools/gen_layout.py`. Try it:

    python -m ledger.cli report data/ledger-2024.dat

The file format is described in docs/format.md. Tests: `python -m unittest discover tests`.
