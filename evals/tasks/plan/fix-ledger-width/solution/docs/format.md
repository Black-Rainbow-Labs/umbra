# Ledger file format

A ledger file is plain text. The first line is the header and names the layout: `SCHEMA` followed
by each column as `name:width`. Every other line is one record, with the columns side by side and
no separators. Text columns are left aligned and padded with spaces. The amount column is right
aligned. The reader refuses a file whose header is not the layout it expects.

The layout is defined in schema/ledger.schema.json. `python tools/gen_layout.py` writes
ledger/_layout_gen.py from it.

## Example

```text
SCHEMA date:10 account:12 memo:20 amount:10
2024-01-02cash        opening balance        5000.00
2024-01-05cash        coffee beans             42.50
```
