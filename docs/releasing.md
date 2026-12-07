# Releasing Umbra

This page explains how a version of Umbra reaches users: the tag, the build, the GitHub release, the
Homebrew formula, the ACP registry entry and the Umbra site. It is for the person who cuts a release.

A release is a tag. Pushing a tag such as `v0.4.1` runs
[.github/workflows/release.yml](../.github/workflows/release.yml), which checks the tag, tests on
Linux, macOS and Windows, builds six archives, and publishes a GitHub release with them and
`SHA256SUMS`.

## The supported targets

| Archive | Platform | The workflow runs the binary |
|---|---|---|
| `umbra-aarch64-apple-darwin.tar.gz` | macOS on Apple silicon | Yes |
| `umbra-x86_64-apple-darwin.tar.gz` | macOS on Intel | No, it is built on an Apple silicon runner |
| `umbra-x86_64-unknown-linux-musl.tar.gz` | Linux on x86_64, a static binary | Yes |
| `umbra-aarch64-unknown-linux-musl.tar.gz` | Linux on arm64, a static binary | Yes |
| `umbra-x86_64-pc-windows-msvc.zip` | Windows on x86_64 | Yes |
| `umbra-aarch64-pc-windows-msvc.zip` | Windows on arm64 | No, it is built on an x86_64 runner |

Each archive holds the program, `README.md` and `LICENSE`. The names carry no version, so
`releases/latest/download/<name>` always gives the newest one.

## What the release workflow does

The jobs run in this order, and a job starts only when the one before it passed.

1. **Check the tag against `Cargo.toml`.** The `version` job reads the version in `Cargo.toml` at the
   tag and fails with "The tag is $TAG and Cargo.toml says $version" when `v<version>` is not the
   tag.
2. **Test.** `cargo test --locked` runs on `ubuntu-24.04`, `macos-latest` and `windows-2022`.
3. **Build.** Each of the six targets is built with `cargo build --release --locked`. The Linux
   targets use `musl-gcc` from the `musl-tools` package.
4. **Run the binary it built.** For the four targets in the table that say Yes, the job runs
   `umbra --version`, then sends an ACP `initialize` request to `umbra acp` and checks that the
   answer contains `"protocolVersion":1`.
5. **Check the Linux binary is static.** For the two musl targets, `file` must report a statically
   linked binary.
6. **Pack.** The program, `README.md` and `LICENSE` go into a `.zip` for Windows and a `.tar.gz` for
   the others.
7. **Publish.** The `publish` job downloads every archive, writes `SHA256SUMS` with `sha256sum`, and
   runs `gh release create` with the title `Umbra <version>` and a note that gives the install
   commands.

`.github/workflows/ci.yml` runs `cargo build --locked` and `cargo test --locked` on the same three
operating systems for every push to `main` and every pull request.

## Cutting a release

From a clean checkout of `main`:

```powershell
pwsh packaging/release.ps1 -Part patch     # or minor, major
pwsh packaging/release.ps1 -NoBump         # the version Cargo.toml already has
pwsh packaging/release.ps1 -WhatIf         # say what would happen
pwsh packaging/release.ps1 -AfterTag       # the tag is pushed already: wait for its release and carry on
```

[packaging/release.ps1](../packaging/release.ps1) refuses a checkout with uncommitted changes or one
that is not on `main`. It raises the version in `Cargo.toml` and `Cargo.lock`, commits, tags and
pushes, waits for the release, then:

1. writes `Formula/umbra.rb` in the tap
   [Black-Rainbow-Labs/homebrew-umbra](https://github.com/Black-Rainbow-Labs/homebrew-umbra) from
   [packaging/homebrew/umbra.rb.template](../packaging/homebrew/umbra.rb.template) and the
   release's `SHA256SUMS`, and pushes it. The tap's own workflow then runs `brew install` and
   `brew test` on macOS and Linux;
2. writes [packaging/acp-registry/umbra/agent.json](../packaging/acp-registry/umbra/agent.json) for
   the new version and pushes it;
3. installs the release on the machine it ran on.

### The Umbra site

`release.ps1` does not change the site. After the release is published, the site needs the new
version, so it offers the download:

1. In the `Black-Rainbow-Labs/black-rainbow-labs-sites` repository, update
   `sites/umbra/src/data/umbra-release.json` with the new version.
2. If the release changed what a user sees, update the chapter in
   `sites/umbra/src/data/umbraDocumentation.ts` as well.
3. From the main checkout of that repository, run `npm run deploy -- umbra`.

### When the release workflow fails

Every job of the release workflow checks out the tag's own commit, so a fix on `main` is in a
build only when the tag points at it.

| The failure | What to do |
|---|---|
| Outside the tagged code: a runner that was never assigned, the network, or `release.yml` itself | Fix the workflow on `main` if it needs it, run `gh workflow run release.yml --ref main -f tag=v<version>`, then `release.ps1 -AfterTag` |
| In the tagged code, and the tag has no published release | Fix it on `main` with `Cargo.toml` still at the same version, move the tag with `git tag -f v<version> <commit>` and `git push --force origin v<version>`, wait until `gh run list --workflow release.yml --branch v<version>` lists the new run, then run `release.ps1 -AfterTag` |
| The tag has a published release | Never move it. Fix the cause on `main` and release a patch version |

Another clone that already has the old tag needs `git fetch origin --tags --force`.

## The ACP registry entry

[packaging/acp-registry/umbra](../packaging/acp-registry/umbra) holds `agent.json` and `icon.svg`, the
files the [ACP registry](https://github.com/agentclientprotocol/registry) asks for in an
`umbra/` folder. `release.ps1` rewrites `agent.json` for every release, so the entry is ready to
submit. Nothing in this repository shows that the registry lists Umbra, and [acp.md](acp.md) says
Umbra is not listed yet. If the registry lists Umbra later, the registry raises the version from this
repository's GitHub releases. Its own checks can be run from a checkout of the registry:

```sh
uv run --with jsonschema .github/workflows/build_registry.py
python3 .github/workflows/verify_agents.py --auth-check --agent umbra
```
