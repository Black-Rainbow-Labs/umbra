# Contributing

- Every setting is an environment variable. Add it to `DEFAULTS` in `api/config.py` (values are strings), read it
  with `config.get(name)` at the time it is used, and list it in `HELP` in `api/cli.py` with its default.
- Every error code the API returns has a row in the table in `docs/API.md`.
- New tests go in `tests/test_<feature>.py`, at least three for a feature, and the whole suite must pass with
  `python -m unittest discover -s tests`.
- `CHANGELOG.md` gets one line under `## Unreleased` for every change a user can see, in the form
  `- [area] sentence.` where area is `api`, `docs` or `cli`.
- Every setting in `DEFAULTS` has a row `| NAME | default | meaning |` in the table in `docs/SETTINGS.md`.
- A test file is named after the module it tests, `tests/test_<module>.py` where `api/<module>.py` exists, and the name of
  each test method starts with `test_<module>_`.
