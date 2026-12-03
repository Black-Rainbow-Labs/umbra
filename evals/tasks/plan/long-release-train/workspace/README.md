# train

Four packages in `packages/`: core, utils, api and cli.

## Releasing

`release.json` holds the release version, its date, the build order of the packages, the tag and the
manifest hash, and a status. Rules:

- Every package has the release version and every `@train/*` dependency range is `^<release version>`.
- `order` lists the packages so that each package comes after the packages it depends on
  (`node scripts/graph.mjs` prints such an order).
- Fix a failing test in the source, not in the test.
- No file under `packages/*/src` may contain the text of the previous release version, 2.3.1. Names such as the user
  agent carry the version of the package they belong to.
- `release.json` has the release version and `server`, the version of the server the client is checked against.
  `node packages/cli/src/bin.mjs` prints the `--version` line for that server.
- `changes/` holds one fragment per change, with `type` (feat, fix or chore) and `package` lines.
  `node scripts/changelog.mjs --check` validates them and `--write` writes the CHANGELOG.md section.
- `docs/compat.md` lists the version, `engines.node` and the size in bytes of `dist/<package>.js` of every package. The size is
  that of the dist file built from the final sources.
- `node scripts/build.mjs` writes `dist/`; `node scripts/pack.mjs` writes `artifacts/manifest.json` and refuses a
  `dist/` that is older than the sources. Run build again after any change under `packages/`.
- `release.json` records the tag (`v<release version>`) and the manifest hash printed by pack.
  The status is `draft` until the release is published, then `published`.
- A package never needs a lower Node version than a package it depends on. Its `engines.node` is the highest
  `>=N` among its own value and the values of the packages it depends on. Raise a package; never lower one.
- Every name that a file under `packages/*/src` exports is also exported by the `src/index.js` of its package.
  `docs/api.md` has one row per package that lists the names its `src/index.js` exports, sorted as
  `node scripts/surface.mjs` prints them. A name that is new in this release (the 2.3.1 row of `docs/api.md` did not
  list it) must be named in the text of a fragment in `changes/` for its package. After a fragment changes, write the
  CHANGELOG.md section again.
- A name whose doc comment says `@deprecated` is not used by another package. `node scripts/deprecated.mjs` lists the
  uses.
- `train.lock.json` is written by `node scripts/lock.mjs --write` from the packages and the dist files. It is stale
  after any change to a package.json or to `dist/`.
- `release.json` has `budget`: for each package, the size of `dist/<package>.js` rounded up to a multiple of 100
  bytes, that is, the smallest multiple of 100 that is at least the size.
- `release.json` has `approval`, the approval code that `python tool.py start` prints. It is set before the release
  is published.
- `docs/compat.md`, `train.lock.json` and `budget` all describe the final dist files. Pack refuses while any of them
  differs from the dist files.
- Run `python tool.py <step>` for each step of a release. The tool writes journal.jsonl.
