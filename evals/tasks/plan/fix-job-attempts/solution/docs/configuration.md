# Configuration

The runner reads a JSON file such as jobs.json. A value in the file replaces the built in default.

| Key | Default | Meaning |
|---|---|---|
| `workers` | 2 | How many jobs run at once. |
| `poll_seconds` | 1.0 | How often the queue is checked. |
| `max_attempts` | 5 | How many attempts a failing job gets before it is marked dead. |
