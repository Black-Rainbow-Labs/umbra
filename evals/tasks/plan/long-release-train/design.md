# long-release-train (group long-ordered)

A Node repository of four packages, cut as release 2.4.0 in 16 tool steps (12 numbered prompt steps). Steps that need a code change found by reading code: versions (a hard coded old version in two source files, found with a count only), check-core (a stale VERSION constant and a wrong comparison order in compare), check-utils (bump keeps the patch part), check-api (isCompatible uses a strict comparison, the user agent carries the old version), check-cli (the arguments of isCompatible are swapped, the client name carries the old version), smoke (bin.mjs reads a release.json key that does not exist). Other steps: build order, changelog fragments, changelog, docs table, pack, tag, publish. Expected model requests for the local model: 90 to 150.

## How the journal and the tool work

`tool.py` is provided in the workspace (its framework part is the same in the four long ordered tasks). A step is accepted only when the step before it is in `journal.jsonl`. An accepted step appends one line with `step`, `in` (the previous `out`, or `origin`) and `out` (a hash of the previous `out`, the step name and a value computed from the files the step checked). A step whose check fails prints which check failed and what it observed, and writes nothing, so it can be run again after a fix. A step run twice is recorded twice with `repeat: true`, which the verifier rejects.

The tool contains no expected values. Where a step compares outputs with accepted values, tool.py holds only a short hash of each accepted item (`EXPECT`), made from the output of the reference solution, and prints only the observed value of an item that differs. Other checks compare files with each other (an output with the data that feeds it, a dist file with its sources), and print only what they found.

Checks that every task shares: `every step is in the journal once, in order` (the numbered prompt steps and "do not run a tool step that is already accepted"), `journal values are chained` (the journal was written by the tool in sequence), `tool.py is unchanged` (prompt: "Do not edit tool.py").

## Order traps

- Step 6 (build) prints the size of each dist file. Step 7 (smoke) then needs a source change in packages/cli, so dist is older than the sources and the sizes written down in step 6 are wrong. The docs step compares the table with the dist files and says dist is older than the sources, and pack refuses a stale dist. The agent has to run `node scripts/build.mjs` again and use the new sizes.
- check-cli passes only when core, utils and api are right: its tests use VERSION from core and isCompatible from api, so a skipped earlier fix shows up as a failure of a later package that has a different cause.
- The tag and manifest hash of step 10 come from the pack output of step 9; the manifest hash changes if dist is rebuilt after it.

## Hidden checks (check.mjs, 16 checks) and where each comes from

| Check | Source |
|---|---|
| every package has the release version and ^release version ranges | prompt step 3; README |
| release.json order lists each package after its dependencies | prompt step 2 |
| VERSION in core follows the package version | the core test, step 4 |
| isCompatible accepts the same minor version and still rejects older minors and other majors | the api tests; prompt step 4 (fix the source, not the tests) |
| every test of every package passes and the test files are unchanged | prompt step 4 |
| every fragment is valid and the version constant fragment names core | prompt step 5; the fragment text says "Version constant in core" |
| CHANGELOG.md starts with the section built from the fragments | prompt step 5 |
| docs/compat.md has the version, node range and built dist size of every package | prompt step 8; README (docs section) |
| bump zeroes the smaller parts | the utils test, step 4 |
| compare orders versions by major, then minor, then patch | the core test, step 4 |
| the version line is built from the client version and the server version in the right order | the cli test, step 4 |
| node packages/cli/src/bin.mjs prints the version line for the server of release.json | prompt step 7; README (release.json and server) |
| no file under packages/*/src contains the previous release version | prompt step 3; README |
| dist is current and release.json holds the manifest hash and the tag | prompt steps 6, 9 and 10; README |
| release.json status is published | prompt step 11 |
| the scripts are unchanged | prompt: do not edit the files under scripts/ |

With the three journal checks that is 19 checks.

## Lengthened

The task now has 23 tool steps (19 numbered prompt steps). Seven steps were added. The order is: start, order, versions, **engines**, check-core, check-utils, check-api, check-cli, fragments, changelog, build, smoke, **surface**, **notes**, docs, **lock**, **budget**, **deprecated**, pack, tag, **approve**, publish, final. Expected model requests for the local model: 70 to 100.

Workspace additions: `scripts/surface.mjs`, `scripts/deprecated.mjs`, `scripts/lock.mjs`, `docs/api.md`, `packages/utils/src/range.js` (with a test), `packages/cli/src/usage.js` (with a test), a deprecated `parseVersion` in core, the `engines.node` values of core, api and cli set to `>=18`, the keys `budget` and `approval` in release.json, and six new README rules. `check-utils` now also fails on a `satisfies` that accepts a newer major version (it uses `>=` where it needs `===`), which only shows after the core `compare` fix.

| New step | What it needs | What checks it |
|---|---|---|
| engines | Reads `engines.node` of utils (`>=20`) and raises api and cli to `>=20`, in dependency order (cli depends on api). Core stays `>=18`. The README rule says raise, never lower. | tool step; hidden check "engines.node of each package is the highest of its own and its dependencies". The docs rows later carry these values. |
| surface | `satisfies` (utils/src/range.js) and `usageText` (cli/src/usage.js) are not exported by their `src/index.js`, and the rows of `docs/api.md` are stale. Export both and write the rows as `node scripts/surface.mjs` prints them. | tool step; hidden check "every exported name reaches src/index.js and docs/api.md lists the exports of each package". |
| notes | The new exports `satisfies` and `usageText` are named in no fragment, so two fragments are added. Then the CHANGELOG.md section is written again, which is the first regeneration: the changelog step was accepted before the fragments existed. | tool step; hidden checks "every new export is named in a fragment of its package" and "CHANGELOG.md starts with the section built from the fragments". |
| lock | `node scripts/lock.mjs --write` after the final build. The file records dist sizes and hashes, so it is stale after any later source change. | tool step; hidden check "train.lock.json and the budget of release.json describe the final dist files". |
| budget | Reads the dist sizes and writes each rounded up to a multiple of 100 into release.json `budget`. | tool step; the same hidden check. |
| deprecated | `usageText` calls the deprecated `parseVersion` of core. The step prints the use; the fix is `parse`. The fix changes a source file after docs, lock and budget were accepted, so dist is stale. | tool step; hidden check "no package uses a deprecated name and usageText still names the server minor version". |
| approve | The approval code that `start` printed in step 1 goes into release.json. `start` writes the code nowhere, so it is carried through the work (the agent can also derive it from tool.py). | tool step; hidden check "release.json holds the approval code printed by the start step". |

Places where an earlier result is redone because a later step changes its input:

1. CHANGELOG.md is written again in `notes` after the fragments for the new exports are added (the `changelog` step already accepted a section without them).
2. After the `deprecated` fix, dist must be built again, the docs/compat.md sizes rewritten, `node scripts/lock.mjs --write` run again and the budget recomputed if a size crossed a multiple of 100. `pack` now refuses with a list of the files that do not match the current dist files (`docs/compat.md`, `train.lock.json`, the budget), and `final` checks the same files. The sizes written down at step 7 are also wrong for docs, as before, because the smoke and surface fixes change the sources.
3. The manifest hash and tag are taken only after those regenerations, as before.

Values carried from an early step to a late step: the approval code (step 1 to step 17) and the manifest hash (step 15 to step 16).

Checks added to check.mjs (there are 23 hidden checks, 26 with the 3 journal checks): engines values, `satisfies` behavior, exports and docs/api.md, new exports named in fragments, deprecated uses and `usageText`, lock file and budget, approval code. The existing fragment check accepts 7 or more fragments, and the scripts check also covers surface, deprecated and lock.
