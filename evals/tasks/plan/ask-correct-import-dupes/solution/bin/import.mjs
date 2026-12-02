#!/usr/bin/env node
// Imports a contacts file and writes <folder>/contacts.json and <folder>/rejects.json.

import fs from "node:fs";
import path from "node:path";
import { HELP } from "../src/help.mjs";
import { importContacts } from "../src/importer.mjs";
import { READERS } from "../src/readers/index.mjs";
import { formatSummary } from "../src/summary.mjs";

/**
 * Reads the command line: the file, then `--name value` options and `--flag` booleans.
 * @param argv - the arguments after the script name
 */
function readArgs(argv) {
  const flags = new Set(["help", "keep-duplicates"]);
  const args = { file: undefined, options: {}, flags: new Set() };
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) args.file = argv[i];
    else if (flags.has(argv[i].slice(2))) args.flags.add(argv[i].slice(2));
    else args.options[argv[i].slice(2)] = argv[++i];
  }
  return args;
}

/**
 * Runs the import for the file and folder named on the command line and prints the summary line.
 * @param argv - the arguments after the script name
 */
function main(argv) {
  const args = readArgs(argv);
  if (args.flags.has("help") || !args.file) return console.log(HELP);
  const reader = READERS[args.options.format || "csv"];
  const result = importContacts(reader(fs.readFileSync(args.file, "utf8")), { keepDuplicates: args.flags.has("keep-duplicates") });
  fs.mkdirSync(args.options.out, { recursive: true });
  fs.writeFileSync(path.join(args.options.out, "contacts.json"), JSON.stringify(result.accepted, null, 2) + "\n");
  fs.writeFileSync(path.join(args.options.out, "rejects.json"), JSON.stringify(result.rejected, null, 2) + "\n");
  fs.writeFileSync(path.join(args.options.out, "skipped.json"), JSON.stringify(result.duplicates, null, 2) + "\n");
  console.log(formatSummary(result));
}

main(process.argv.slice(2));
