# Upload rules

- Errors use the body `{"error": {"code": ..., "message": ...}}`. Raise `ApiError` inside the handler.
- Every refused request is recorded with `log_rejection(user, code)`. The handler already does this for every `ApiError`.
- A refused request stores nothing. Check everything before the first file is written.
- Checks run in this order, and the first one that fails decides the answer: a request with no files, file names,
  the size limit, the user's quota.
- A message about a size limit names the limit in whole megabytes, for example `quota of 20 MB reached`.
- 1 MB is 1024 * 1024 bytes.

## Error codes

Every error code the service returns has one row in this table.

| code | status | meaning |
|---|---|---|
| no_files | 400 | the request has no files |
| invalid_name | 400 | the file name or its extension is not allowed |
| too_large | 413 | the files of one request add up to more than the limit |
| quota_exceeded | 413 | storing the files would pass the user's quota |
