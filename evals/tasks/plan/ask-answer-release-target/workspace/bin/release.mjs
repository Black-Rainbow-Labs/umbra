#!/usr/bin/env node
// Usage: node bin/release.mjs [--dry-run]. Releases the project in the current folder.

import { spawnSync } from "node:child_process";
import { publishPackage } from "../lib/publish.mjs";
import { release } from "../release/release.mjs";

/**
 * Runs `npm test` in the root and reports whether it passed.
 * @param root - the project root folder
 */
async function runTests(root) {
  return spawnSync("npm", ["test"], { cwd: root, shell: true }).status === 0;
}

release({ root: process.cwd(), runTests, publish: publishPackage, dryRun: process.argv.includes("--dry-run") }).catch((error) => {
  console.error(`release: ${error.message}`);
  process.exitCode = 1;
});
