# Release notes

A release is the list of steps in `release/steps/index.mjs`. `release()` runs them in order and stops at the first
step that throws.

- Registry URLs are read from `registries.json` when the step runs, with `readRegistries` from `lib/config.mjs`.
  A URL is never written into code.
- Uploading goes through `ctx.publish(url, pkg)`, never by calling `fetch` in a step. The real function is
  `publishPackage` in `lib/publish.mjs`, and a test passes its own.
- A step that changes something outside the repository appends `{ step, version, target }` to
  `release-log.json` with `appendLog`. `target` is the registry name for a publish step.
- In a dry run (`ctx.dryRun`) such a step changes nothing and prints `would <verb> <details>` instead.
- The tag step comes after every step that can fail. A release that stopped early has no tag entry.
- A failure is an `Error` with a plain message. The command prints `release: <message>` and exits with code 1.
