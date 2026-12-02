# long-config-migration (group long-ordered, contextWindow 32768)

A Python service configuration migration from six legacy ini files to JSON, with 15 tool steps (13 numbered prompt steps) and a context window of 32768 tokens, so the history is compacted during the work. Steps that need a code change found by reading code: generate (the generator has no int or list type), migrate-values (boolean spellings and list splitting in migrate.py), migrate-units (seconds to milliseconds), test (the loader replaces falsy values with defaults), docs (gen_docs.py does not sort the keys), smoke (the key count reads the files, not the configs with defaults). Other steps: schema from the survey, defaults.json, renames.json, cutover, archive, seal. Expected model requests for the local model: 100 to 160.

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

## Hidden checks (check.py, 12 checks) and where each comes from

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

With the three journal checks that is 15 checks.
