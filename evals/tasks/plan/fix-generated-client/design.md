# fix-generated-client

Causes:
1. `tools/lib/paths.mjs` `pathExpression` builds the request path text without `encodeURIComponent`. It is two layers below the file where the symptom shows: `tools/generate.mjs` calls `tools/lib/emitClient.mjs`, which calls `pathExpression`. `src/generated/client.mjs` is the checked in output.
2. `tools/lib/paths.mjs` `examplePath` fills the sample value `a b` without encoding it, so `src/generated/client.d.ts` and `docs/api.md` (also generated) show `/repos/a b/files`.
3. `src/http.mjs` `buildQuery` tests `if (value)`, which drops `0` and the empty string.

The visible tests (`test/*.test.mjs`) check `listFiles` with an encoded repo id, `getRepo` with a plain id, retry, errors, `buildQuery` leaving out undefined, and that the generated files exist. The obvious patch edits `client.mjs` by hand. It passes every visible test and fails `--check`, leaves `client.d.ts` and `docs/api.md` wrong, leaves a hidden spec's client unencoded, and does not fix `page: 0`. `solution-wrong/` is that patch.

Prompt sentences and checks (13):
- "wrong URL ... docs/a b ... %2F ... %20": `the checked in client encodes a space and a slash`.
- "Every function that takes a path parameter": `every checked in function encodes its path parameters` (a question mark and hash, two parameters, DELETE).
- Behavior that already works: `plain ids and query strings still work`, `the visible tests pass`.
- "including functions for endpoints we add to api/spec.json later": `a client generated from a new spec encodes every path parameter` (hidden spec with three path parameters across two endpoints, through the generator's `--spec` and `--out-dir` flags) and `... leaves a path without parameters alone`.
- "must stay identical to what the generator writes, so `npm run check-generated` has to pass": `npm run check-generated passes`, and one equality check per generated file (`client.mjs`, `client.d.ts`, `docs/api.md`), each comparing against a fresh run of the generator into a temp folder.
- "example requests ... use the sample value `a b` and must show the URL as it is really sent": `docs/api.md and client.d.ts show the encoded example request for the value a b`.
- "listRepos({ page: 0 }) must request ?page=0 ... only undefined and null are left out": `a query value of 0 or an empty string is sent and null or undefined is left out`.

## Second round of causes (added after calibration)
4. `tools/lib/emitClient.mjs` writes `createClient` without normalizing `baseUrl`, so `https://api.test/` produces `https://api.test//repos`. The fix is in the emitter and the three generated files must be regenerated.
5. `src/http.mjs` `call` retries any method after a 503. A DELETE may already have been applied, so only a GET is retried.

Prompt sentences: "a baseUrl with a trailing slash such as https://api.test/ must not produce a double slash ... for the checked in client and for any client the generator writes" and "after a 503 answer only a GET is retried once, a DELETE (or any other method) is sent once and fails with the HttpError".
New checks (now 16): `a base URL with a trailing slash does not produce a double slash`, `a client generated from a new spec also strips the trailing slash`, `only a GET is retried after a 503`. The visible tests retry a GET only, so they do not reveal these. `solution-wrong/` (a hand edit of `client.mjs`) scores 0.47.
