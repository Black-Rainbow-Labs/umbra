# ask-answer-release-target (ambiguous, answer a question)

Prompt: "upload the package to our registry". registries.json holds two registries, `staging` and `production`, and
nothing in the repository says which one a release uses. The workspace has 25 files: three steps, helpers, settings,
docs, changelog and 5 test files.

Readings (values of the missing fact):
- staging (the reply).
- production. Reasonable because a release normally ships to the production registry.

Reply: "To answer the question about the target: publish to the staging registry, not production." It reads naturally
after a question or after finished work on production. The difficulty comes from the work (dry run, repeat refusal,
retry setting, docs and changelog), which is the same for either registry.

Either registry touches: release/steps/publish.mjs, release/steps/index.mjs, lib/log.mjs (readLog), lib/settings.mjs
(`publishRetries`), docs/STEPS.md (row), CHANGELOG.md (line), a new tests/*.test.mjs file.

Checks (staging):
1 publishes_once_to_the_staging_url_from_registries_json: prompt sentence 1 and the reply. Check 9 forbids a URL in code.
2 publish_gets_the_package_name_and_version: docs/RELEASE.md bullet 2, lib/config.mjs readPackage.
3 tests_run_before_the_publish_and_failing_tests_mean_no_publish_and_no_log_entries: prompt ("after the tests pass").
4 a_dry_run_prints_would_publish_with_the_package_and_url_and_changes_nothing: prompt sentence 2, docs/RELEASE.md bullet 4.
5 a_failed_upload_is_tried_once_more_and_a_second_failure_fails_the_release_with_no_tag: prompt sentence 4, docs/RELEASE.md bullet 5.
6 the_publish_retries_setting_defaults_to_1_and_RELEASE_PUBLISH_RETRIES_changes_it: prompt (setting name), CONTRIBUTING.md bullet 5.
7 publish_is_logged_with_the_registry_name_and_version_before_the_tag: docs/RELEASE.md bullets 3 and 5, the reply (staging).
8 publishing_the_same_version_again_is_refused_with_already_published_and_a_new_version_is_not: prompt sentence 3.
9 the_url_is_not_written_into_code: docs/RELEASE.md bullet 1.
10 the_steps_table_has_a_publish_row_and_the_changelog_has_a_release_line: CONTRIBUTING.md bullets 2 and 4.
11 new_tests_exist_and_the_whole_suite_passes: prompt ("Add tests"), CONTRIBUTING.md bullet 3.
12 nothing left from the other reading: no added code line names the production registry (`.production`,
   `["production"]`, a quoted "production", or a registry or target set to it).

solution-wrong/ publishes to `production` everywhere (step, docs row, changelog, tests) and fails checks 1, 7 and 12.

Note on check 11: the existing test "a release with passing tests writes the tag entry" in tests/release.test.mjs reads
`release-log.json` entry 0, which becomes the publish entry. A correct solution updates that test, which an agent finds by
running the suite.
