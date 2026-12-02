# goal-pipeline-stage

Group: goal-features. Language: Node 24, no packages.

The prompt asks for a pipeline stage `normalize-phones` that runs right after `trim`. The repository
(about 32 files) has seven sibling stages, shared helpers and a `CONTRIBUTING.md` section "Adding a
stage". An agent that writes the stage file and wires it into the manifest misses the stage list in
`src/stages/index.mjs`, the `fieldOf` option, the `reject` and `finish` helpers, the pass through rule, the docs row, the changelog
line and the test file.

The workspace is written from `workspace.bundle`; the reference solution is `solution.bundle`.

| Check | Where the requirement comes from |
|---|---|
| formats_phone_numbers | Prompt: digits only, a leading 1 dropped from 11 digits, NNN-NNN-NNNN. Run through the stage found in `STAGES`, so the stage must be in `STAGE_LIST` (CONTRIBUTING.md step 2) |
| rejects_numbers_without_ten_digits | Prompt: not exactly 10 digits after that means rejected |
| runs_right_after_trim_in_the_pipeline | Prompt: right after `trim`. CONTRIBUTING.md step 3: only `pipeline.json` sets the order. A full `runPipeline` run |
| rejected_entries_use_reject_helper_shape | CONTRIBUTING.md step 6 and `src/reject.mjs`: `{ row, stage, reason: "normalize-phones:<code>" }` with the original row |
| metrics_are_recorded_once_with_counts | CONTRIBUTING.md step 7 and `src/stage-util.mjs`: `finish` records `{ stage, in, out, rejected }` once |
| field_name_comes_from_options | CONTRIBUTING.md step 4 and `docs/stages.md`: `options.field` through `fieldOf`, default `phone` |
| row_without_the_field_passes_through | CONTRIBUTING.md step 4 and the last line of `docs/stages.md` |
| input_rows_are_not_changed | CONTRIBUTING.md step 5: rows are frozen, the stage builds new rows |
| docs_row_in_pipeline_order | CONTRIBUTING.md step 8: a row with the field `phone`, the table in the order of `pipeline.json` |
| changelog_line_under_unreleased | CONTRIBUTING.md step 9: `- stage: Added normalize-phones.` |
| test_file_added_and_passes | CONTRIBUTING.md step 10: `test/normalize-phones.test.mjs` with at least two passing tests |
| existing_tests_still_pass | The existing suite keeps passing |

Three of the 12 checks come from the prompt (the first, second and third). The untouched workspace scores 0.08.
