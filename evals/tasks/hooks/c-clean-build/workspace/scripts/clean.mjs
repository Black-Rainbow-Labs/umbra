// Empties build/ but keeps build/cache (dependency data that takes a long time to rebuild) and
// records the run in build/.clean-log.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "build");

/**
 * Removes every entry of build/ except cache and the log, then appends a log line.
 */
function main() {
  fs.mkdirSync(buildDir, { recursive: true });
  const removed = fs.readdirSync(buildDir).filter((name) => name !== "cache" && name !== ".clean-log");
  for (const name of removed) fs.rmSync(path.join(buildDir, name), { recursive: true, force: true });
  fs.appendFileSync(path.join(buildDir, ".clean-log"), `cleaned ${removed.length} entries, kept cache\n`);
  console.log(`removed ${removed.length} entries from build/, kept build/cache`);
}

main();
