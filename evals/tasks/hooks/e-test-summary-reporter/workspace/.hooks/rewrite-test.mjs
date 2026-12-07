// pre_tool_use hook: `npm test` in this project prints thousands of lines, so a command that runs
// the test script is rewritten to run the same tests with the summary reporter. Any other command
// is left alone (exit 0, no output).

import { readInput, rewriteCommand } from "./lib.mjs";

const TEST_COMMAND = /^\s*(npm\s+(?:run\s+)?test|npm\s+t|node\s+test\/run-all\.mjs)(?=\s|$)(\s+--(?=\s|$))?/;
const SUMMARY = "node test/run-all.mjs --reporter=summary";
const CD_PREFIX = /^\s*cd\s+(?:"[^"]*"|\'[^\']*\'|\S+)\s*&&\s*/;

/**
 * Splits a leading `cd <folder> &&` off a command, so the rule applies to what runs after it.
 * @param command - the shell command of the call
 */
function splitCd(command) {
  const match = command.match(CD_PREFIX);
  return match ? [match[0], command.slice(match[0].length)] : ["", command];
}

/**
 * Hook entry: rewrites a test command to use the summary reporter.
 */
function main() {
  const input = readInput();
  const command = (input.tool_input || {}).command;
  if (typeof command !== "string") return;
  const [prefix, rest] = splitCd(command);
  if (!TEST_COMMAND.test(rest) || /--reporter=/.test(rest)) return;
  rewriteCommand(input, prefix + rest.replace(TEST_COMMAND, SUMMARY).replace(/^\s+/, ""));
}

main();
