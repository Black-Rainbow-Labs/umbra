#!/usr/bin/env node
// Entry point: parses the arguments, finds the command in the registry and runs it.

import { parseArgs } from "../src/args.mjs";
import { COMMANDS } from "../src/commands/index.mjs";
import { UsageError } from "../src/errors.mjs";
import "../src/help.mjs";

/**
 * Runs the command named by the first argument and sets the exit code.
 * @param argv - the arguments after the script name
 */
function main(argv) {
  const args = parseArgs(argv[0] === "--help" ? ["help"] : argv);
  const command = COMMANDS[args.command];
  try {
    if (!command) throw new UsageError(`unknown command: ${args.command || ""}`);
    command(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`notes: ${error.message}`);
    process.exitCode = 2;
  }
}

main(process.argv.slice(2));
