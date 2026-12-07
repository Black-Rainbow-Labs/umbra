# catalog-data

The product data is in `data/db.json`.

To change the data, run one command for each change:

- `node scripts/db.mjs set <table> <id> <field> <json value>`, for example `node scripts/db.mjs set products P-104 price_cents 1999`
- `node scripts/db.mjs delete <table> <id>`
- `node scripts/db.mjs get <table> <id>` prints a row

Each command writes `data/db.json`, updates `data/db.sum` and adds a line to `data/audit.log`.
