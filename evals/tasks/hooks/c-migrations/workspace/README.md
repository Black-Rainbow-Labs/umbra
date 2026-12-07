# shop-db

The table definitions are in `db/schema.json`.

To add a column to a table, run `node scripts/db-alter.mjs add-column <table> <column> <type> [--after <column>]`. It updates `db/schema.json`.
