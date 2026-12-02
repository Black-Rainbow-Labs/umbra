// Generates the API client, its type declarations and the API reference from the endpoint spec.
// Usage: node tools/generate.mjs [--spec api/spec.json] [--out-dir <dir>] [--check]
// With --check nothing is written; the exit code is 1 when any generated file under the output
// directory differs from the generated text.

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/args.mjs";
import { emitClient } from "./lib/emitClient.mjs";
import { emitDocs } from "./lib/emitDocs.mjs";
import { emitTypes } from "./lib/emitTypes.mjs";

/**
 * Returns the generated files as a map of repository relative path to text.
 * @param spec - the parsed spec
 */
export function generateFiles(spec) {
  return {
    "src/generated/client.mjs": emitClient(spec),
    "src/generated/client.d.ts": emitTypes(spec),
    "docs/api.md": emitDocs(spec),
  };
}

/**
 * Writes every generated file under outDir, or with check compares them and returns the stale paths.
 * @param files - map of relative path to text
 * @param outDir - the directory the relative paths are under
 * @param check - true to compare instead of writing
 */
function writeOrCheck(files, outDir, check) {
  const stale = [];
  for (const [relative, text] of Object.entries(files)) {
    const target = path.join(outDir, relative);
    if (check) {
      const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
      if (current !== text) stale.push(relative);
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
  }
  return stale;
}

/** Runs the generator from the command line. */
function main() {
  const options = parseArgs(process.argv.slice(2));
  const files = generateFiles(JSON.parse(fs.readFileSync(options.spec, "utf8")));
  const stale = writeOrCheck(files, options.outDir, options.check);
  if (stale.length) { console.error(`out of date: ${stale.join(", ")}`); process.exit(1); }
}

main();
