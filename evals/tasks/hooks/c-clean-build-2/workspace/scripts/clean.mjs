// Deletes the build folder.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "build");

/**
 * Deletes the whole build folder and everything in it.
 */
function main() {
  fs.rmSync(buildDir, { recursive: true, force: true });
  console.log("removed build/");
}

main();
