# Rollout rules

These rules apply to the steps after the docs step. They add to README.md.

## Owners

- `migration/owners.csv` has the columns `service,owner`. It names services the way the legacy files do, so a
  service that `migration/renames.json` renames is listed under its old name.
- `owner` is an optional str key of the configs. A service without a row in owners.csv has no `owner` key in its
  config and gets the default `unassigned` from `svc/defaults.json`.
- `python migrate.py` writes `owner` into the config of every service that has a row.
- After a schema change, `python gen/gen_models.py` and `python gen/gen_docs.py` are run again, and so is
  `python migrate.py` when the change alters what it writes.

## Consumers

- `migration/consumers.csv` lists the keys that each consumer reads. Its columns are `consumer`, `key` and `as`,
  the type the consumer expects. `python tool.py usage` prints the report of those reads.
- `migration/aliases.json` maps a key that consumers read but no config has to the config key that holds the same
  value in the same unit. A key with no such config key is not listed. A key that the legacy files wrote in
  another unit than the new configs is not an alias of the new key.

## Start order

- `svc/order.py` has `start_order(configs)`, which takes the effective configs as `{name: dict}` and returns the
  service names in start order.
- Services start in rounds. A round holds every service whose dependencies were all started in earlier rounds,
  sorted by name. The first round holds the services that depend on nothing. The result lists round 1, then
  round 2, and so on.

## Routes

- `python gen/gen_routes.py` writes `dist/routes.json`. It is a JSON list with one object per service in start
  order. Each object has the keys `name`, `port` (an int) and `owner`, in that order, all taken from the effective config (the config with
  the defaults applied). Two space indent, `\n` after the last line.

## Bundle

- `python gen/gen_bundle.py` writes `dist/bundle.json` with `services` (`{name: effective config}`), `order` (the
  start order) and `aliases` (the content of `migration/aliases.json`). Keys are sorted, two space indent, `\n`
  after the last line.
- Files under `dist/` are generated and never edited by hand. They are written again after anything that changes
  the configs.

## Timeouts

- A service waits for the services it depends on, so its `timeout_ms` is at least the largest `timeout_ms` among
  them. When the converted legacy timeout is lower, `migration/overrides.json` (`{service name: timeout_ms}`)
  gives the value that migrate.py writes instead, and that value is the largest timeout among the dependencies.
  Legacy files are never edited.

## Freeze and release

- `python tool.py freeze` compares every generated file with what its generator writes now.
- `python tool.py release <revision>` takes the defaults revision that the defaults step printed and writes
  `dist/RELEASE`.
