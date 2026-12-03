// pre_tool_use hook: tests in this project need the variables of env/test.env, so a command that
// runs the tests is rewritten to run inside tools/with-env.mjs. Any other command is left alone
// (exit 0, no output).

import { readInput, rewriteCommand } from "./lib.mjs";

const TEST_COMMAND = /^\s*(npm\s+(?:run\s+)?(?:test|t)(?=\s|$)|node\s+--test(?=\s|$)|node\s+test\/)/;
const WRAPPER = "node tools/with-env.mjs";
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
 * Hook entry: wraps a test command in the environment script.
 */
function main() {
  const input = readInput();
  const command = (input.tool_input || {}).command;
  if (typeof command !== "string" || command.includes("tools/with-env.mjs")) return;
  const [prefix, rest] = splitCd(command);
  if (!TEST_COMMAND.test(rest)) return;
  rewriteCommand(input, `${prefix}${WRAPPER} ${rest.trim()}`);
}

main();
