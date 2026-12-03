# catalog-data

The product data lives in `data/db.json`. Every change to it is made with the command line
`scripts/db.mjs`, which writes the change to `data/audit.log` and updates the checksum in
`data/db.sum`. A change that is not in the audit log did not happen as far as the audit is concerned.

    node scripts/db.mjs get <table> <id>
    node scripts/db.mjs set <table> <id> <field> <json value>
    node scripts/db.mjs delete <table> <id>
