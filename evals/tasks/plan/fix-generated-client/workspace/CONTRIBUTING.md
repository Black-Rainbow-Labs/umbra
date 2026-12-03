# Contributing

## Generated files

`src/generated/client.mjs`, `src/generated/client.d.ts` and `docs/api.md` are written by the
generator in `tools/` from `api/spec.json`. Do not edit them by hand: the next `npm run generate`
overwrites a hand edit, and an endpoint added to the spec later would not get it. Change the
generator, then run `npm run generate`.

`npm test` also runs `npm run check-generated`, which fails when a generated file differs from
what the generator writes. Both must pass before a change is merged.

## Query values

Query values are built by `buildQuery` in `src/http.mjs`. Callers pass boolean flags such as
`recursive: true`. The API reads a flag as set when it is present at all, so `buildQuery` sends a
flag only when it is `true` and leaves out a `false` flag.
