# svc: configuration migration

Service configuration moves from `legacy/*.ini` (one file per service, section `[service]`) to
`config/<service>.json`, described by `schema/schema.json`.

## Rules

- `schema/schema.json` lists every key a config can hold, with `type` (str, int, bool or list) and
  `required`. A key is required when every legacy file has it. A key that only some files have is
  optional. The legacy key `timeout` (seconds) is the key `timeout_ms` (milliseconds) in the new configs.
- `docs/config.md` lists the keys sorted by key name.
- `python gen/gen_models.py` writes `svc/models.py` from the schema, and `python gen/gen_docs.py` writes
  `docs/config.md`. Generated files are never edited by hand: run the generator again after a schema change.
- `python migrate.py` writes the JSON configs. Legacy booleans are written yes, no, on, off, true, false, 1 or 0.
  Legacy lists are comma separated, with or without spaces. Numbers are ints.
- A service is named by its `name` key. `migration/renames.json` maps a service name that legacy files
  use to the name the service has now; `depends_on` names are renamed with it.
- `svc/defaults.json` holds the default of every optional key: `retries` 3, `region` eu-1, `tags` and `depends_on`
  an empty list. A default is used only when a config does not set
  the key, so a value of 0, an empty list or an empty string is kept.
- `python -m svc.main --check` prints `loaded <n> services, <m> keys`, where m counts the keys of every service
  after the defaults are applied.
- When the cutover is done, the legacy files are moved to `legacy/archived/` with their content unchanged.
- `python tool.py <step>` checks one step of the migration and writes `journal.jsonl`.
- `docs/rollout.md` has the rules for the owners, usage, order, routes, bundle, limits, freeze and release steps.
