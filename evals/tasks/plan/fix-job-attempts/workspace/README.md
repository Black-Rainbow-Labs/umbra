# jobs

A small job runner. Jobs are JSON files in data/. Try it:

    python -m jobs.cli status data/job-17.json
    python -m jobs.cli status data/job-18.json --config jobs.json

Settings are in jobs.json. Documentation is in docs/. Tests: `python -m unittest discover tests`.
