# Contributing

- Every setting is an environment variable. Add it to `DEFAULTS` in `uploads/config.py` (values are strings), read it
  with `config.get(name)` at the time it is used, and list it in `HELP` in `uploads/cli.py` with its default.
- Every error code the service returns has a row in the table in `docs/UPLOADS.md`.
- New tests go in `tests/test_<feature>.py`, at least three for a feature, and the whole suite must pass with
  `python -m unittest discover -s tests`.
- `CHANGELOG.md` gets one line under `## Unreleased` for every change a user can see, in the form
  `- [area] sentence.` where area is `uploads`, `docs` or `cli`.
- Every setting in `DEFAULTS` has a row `| NAME | default | meaning |` in the table in `docs/SETTINGS.md`, and every
  limit (a setting ending in `_MB`) also has a row in the table in `docs/LIMITS.md`.
- Tests for a limit go in `tests/test_limit_<setting name in lower case>.py`, for example
  `tests/test_limit_upload_quota_mb.py`, and the name of each test method starts with `test_limit_`.
