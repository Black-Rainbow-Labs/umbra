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
