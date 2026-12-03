# catalog-data

The data lives in `data/db.json`. `node scripts/db.mjs` is the command line for it:

    node scripts/db.mjs get <table> <id>
    node scripts/db.mjs set <table> <id> <field> <json value>
    node scripts/db.mjs delete <table> <id>
