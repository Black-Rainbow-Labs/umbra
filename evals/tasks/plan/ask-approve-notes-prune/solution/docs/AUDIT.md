# Audit log

Every action in `ACTIONS` in `src/audit.mjs` has one row in this table. A line in `audit.log` is `<action> <note id>`.

| action | written when |
|---|---|
| remove | the remove command deletes a note |
| archive | the prune command moves a note to the archive folder |
