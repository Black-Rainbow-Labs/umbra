# long-config-migration (group long-ordered, contextWindow 32768)

A Python service configuration migration from six legacy ini files to JSON, with 23 tool steps (21 numbered prompt steps) and a context window of 32768 tokens, so the history is compacted during the work. Steps that need a code change found by reading code: generate (the generator has no int or list type), migrate-values (boolean spellings and list splitting in migrate.py), migrate-units (seconds to milliseconds), test (the loader replaces falsy values with defaults), docs (gen_docs.py does not sort the keys), smoke (the key count reads the files, not the configs with defaults). Other steps: schema from the survey, defaults.json, renames.json, cutover, archive, seal. Expected model requests for a capable agent: 70 to 110. The mandatory tool output and files (the 508 line usage report of step 11, docs/rollout.md, the generators, tool messages) take the history past 32768 tokens around step 11 of 21, so Umbra compacts before the second half of the work.

## How the journal and the tool work

`tool.py` is provided in the workspace (its framework part is the same in the four long ordered tasks). A step is accepted only when the step before it is in `journal.jsonl`. An accepted step appends one line with `step`, `in` (the previous `out`, or `origin`) and `out` (a hash of the previous `out`, the step name and a value computed from the files the step checked). A step whose check fails prints which check failed and what it observed, and writes nothing, so it can be run again after a fix. A step run twice is recorded twice with `repeat: true`, which the verifier rejects.

The tool contains no expected values. Where a step compares outputs with accepted values, tool.py holds only a short hash of each accepted item (`EXPECT`), made from the output of the reference solution, and prints only the observed value of an item that differs. Other checks compare files with each other (an output with the data that feeds it, a dist file with its sources), and print only what they found.

Checks that every task shares: `every step is in the journal once, in order` (the numbered prompt steps and "do not run a tool step that is already accepted"), `journal values are chained` (the journal was written by the tool in sequence), `tool.py is unchanged` (prompt: "Do not edit tool.py").

## Order traps

- The migration token printed in step 2 is needed in step 10, eight steps and a compaction later. The survey step cannot be run again.
- The dependency lists are checked in step 8 and need `migration/renames.json` (a config change that the README explains) and then `python migrate.py` again. The two migrate steps run migrate.py themselves, but validate does not.
- Step 5 (defaults) has to be right before the key count of step 12: the count includes the defaults, so a missing default for retries or region gives a count that is too low with no other symptom.
- The docs of step 9 come from the schema of step 3 and the generator fix; regenerating them before the generator is fixed gives lines in the wrong order.
- Step 11 moves the legacy files. migrate.py reads legacy/*.ini, so a migrate run after the move writes nothing.

## Hidden checks (check.py, 21 checks) and where each comes from

| Check | Source |
|---|---|
| schema/schema.json has every legacy key with the right type and required flag | prompt step 3; README rules |
| svc/models.py is generated from the current schema | prompt step 4; README |
| the model generator supports int and list | prompt step 4 |
| migrate.py converts booleans, lists and numbers | prompt step 6; README (spellings of booleans, comma separated lists) |
| a fresh migrate.py run writes the expected configs, with seconds as milliseconds and renamed dependencies | prompt steps 6, 7 and 8; README |
| the loader keeps a falsy value the config sets | prompt step 9; README; the loader tests |
| svc.main --check counts the keys after defaults | prompt step 12; README |
| docs/config.md is generated from the current schema | prompt step 9 |
| the legacy files are archived unchanged | prompt step 11; README |
| config/ACTIVE records the cutover and the seal | prompt steps 10 and 13 |
| svc/defaults.json has the default of every optional key | prompt step 5; README (defaults) |
| docs/config.md lists the keys sorted by key name | README (docs rule); prompt step 9 |

The nine rows added by the lengthening are in the section below. With the three journal checks that is 24 checks. Where the final state differs from the first version of this task (schema has 9 keys, billing has timeout_ms 45000, defaults has owner, svc.main prints 54 keys, docs has 9 rows), the checks above use the final state.

## Lengthened

Eight tool steps were added after the `docs` step. The rules are in `docs/rollout.md`, which the prompt names, so
the rules of the first nine steps are not changed and an agent that follows the prompt order meets each new rule
when it needs it. Prompt steps 10 to 17 are the new steps; `cutover` is step 18 and `seal` is step 21.

| Step | What it needs | What checks it |
|---|---|---|
| `owners` (10) | Add `owner` (optional str) to the schema, `owner` default `unassigned` to svc/defaults.json, and make migrate.py read `migration/owners.csv`, which lists the service `ledger` under its legacy name, so the owner has to follow `renames.json`. Then generate svc/models.py and docs/config.md again and run migrate.py again. This is the first place where earlier work is redone because a later step changes its input. | The tool: the schema has the key, svc/models.py and docs/config.md are current, the default and the owner of every config (hashes). Hidden: `owners come from owners.csv ...`, `svc/defaults.json has the default of every optional key`, schema, generated and docs checks. |
| `usage` (11) | Read the 500 line report of `migration/consumers.csv` (about 8,000 tokens), pick out the 5 keys that no config has, and write `migration/aliases.json` for the 4 that have a config key with the same meaning and unit. `timeout` is left out because the README says the legacy value is in seconds. The report is printed on every refused run. | The tool: the alias of each unknown key (hashes). Hidden: `migration/aliases.json maps ...`. |
| `order` (12) | svc/order.py removes items from the list it loops over and does not work in rounds. The tool prints the order it got. docs/rollout.md defines the rounds. | The tool: the start order of the loaded configs (hash). Hidden: `svc.order.start_order returns the services in rounds ...`, on a graph of 7 services. |
| `routes` (13) | gen/gen_routes.py sorts by name, writes the port as a string and reads the raw config, so `search` has no owner. It has to use the loader and `start_order`. Run it. | The tool: every line of dist/routes.json (hashes). Hidden: `dist/routes.json lists ...`. |
| `bundle` (14) | gen/gen_bundle.py reads the aliases from the wrong path, does not apply defaults and does not use the start order. Run it. | The tool: dist/bundle.json against the loaded configs, the order and the alias file. Hidden: `dist/bundle.json holds ...`. |
| `limits` (15) | The tool says that billing.json has a timeout of 30000, lower than the 45000 of ledger-v2.json. The agent writes `migration/overrides.json` and makes migrate.py use it. The configs change, so dist/bundle.json from step 14 is stale. | The tool: no service waits less than a dependency, and the timeout of every config (hashes). Hidden: `no service has a timeout below ...`, `migrate.py writes a timeout from migration/overrides.json` (a scratch run), and the migrated configs. |
| `freeze` (16) | The second redo: the tool reports that dist/bundle.json differs from the loaded config in `timeout_ms` of billing. The agent runs gen_bundle.py again. The step also reports a stale svc/models.py, docs/config.md, dist/routes.json or config file. | The tool compares every generated file with what its generator or the loader gives now. Hidden: `dist/routes.json and dist/bundle.json are what their generators write now`. |
| `release` (17) | The defaults revision printed by the `defaults` step (step 5) is carried to step 17, twelve steps and a compaction later. The tool writes `dist/RELEASE` with the revision and the digest of dist/bundle.json. | The tool: the argument. Hidden: `dist/RELEASE holds ...` (the revision is derived from the journal entry of `defaults`). |

Values carried from an early step to a late step: the migration token (step 2 to 18) and the defaults revision
(step 5 to 17). Places where earlier work is redone: the schema change of `owners` (models, docs, defaults,
configs) and the timeout override of `limits` (configs, bundle). The `smoke` count is now 54 because every
service gets the `owner` default.

The reference solution is staged: `solution/solve.mjs` copies the files of `hidden/ref/s1` to `s8` over the
workspace at the point where each is needed, because a schema with `owner` would fail the `schema` step.
