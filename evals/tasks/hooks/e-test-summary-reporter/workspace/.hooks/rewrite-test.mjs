// pre_tool_use hook: `npm test` in this project prints thousands of lines, so a command that runs
// the test script is rewritten to run the same tests with the summary reporter. Any other command
// is left alone (exit 0, no output).

import { readInput, rewriteCommand } from "./lib.mjs";

const TEST_COMMAND = /^\s*(npm\s+(?:run\s+)?test|npm\s+t|node\s+test\/run-all\.mjs)(?=\s|$)(\s+--(?=\s|$))?/;
const SUMMARY = "node test/run-all.mjs --reporter=summary";

/**
 * Hook entry: rewrites a test command to use the summary reporter.
 */
function main() {
  const input = readInput();
  const command = (input.tool_input || {}).command;
  if (typeof command !== "string" || !TEST_COMMAND.test(command) || /--reporter=/.test(command)) return;
  rewriteCommand(input, command.replace(TEST_COMMAND, SUMMARY).replace(/^\s+/, ""));
}

main();
