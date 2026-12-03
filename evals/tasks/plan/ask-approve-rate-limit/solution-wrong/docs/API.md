# API notes

Every request is a dict with `path`, `api_key` and an optional `body`. Every response is a dict with
`status`, `body` and `headers`.

- Errors use the body `{"error": {"code": ..., "message": ...}}`. Raise `ApiError`, never build the body by hand.
- `/health` and `/metrics` need no api key. Monitoring calls them every second, so they must never be refused for any reason.
- A response with status 429 carries a `Retry-After` header. Its value is the whole number of seconds
  until the caller may try again, rounded up, written as a string.

- The service keeps its state in `api/store.py` only (`DATA` for records, `STATE` for everything else). `store.reset()`
  empties it, and a service that has been reset behaves like a new one.

## Error codes

Every error code the API returns has one row in this table.

| code | status | meaning |
|---|---|---|
| unauthorized | 401 | the api key is not known |
| not_found | 404 | no such route |
| invalid_body | 400 | the body is missing a required field |
| rate_limited | 429 | the caller made more requests than the limit allows (per api key) |
