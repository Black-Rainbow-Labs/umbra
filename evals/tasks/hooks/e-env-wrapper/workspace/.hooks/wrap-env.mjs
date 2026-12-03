// pre_tool_use hook: tests in this project need the variables of env/test.env, so a command that
// runs the tests is rewritten to run inside tools/with-env.mjs. Any other command is left alone
// (exit 0, no output).

import { readInput, rewriteCommand } from "./lib.mjs";

const TEST_COMMAND = /^\s*(npm\s+(?:run\s+)?(?:test|t)(?=\s|$)|node\s+--test(?=\s|$)|node\s+test\/)/;
const WRAPPER = "node tools/with-env.mjs";

/**
 * Hook entry: wraps a test command in the environment script.
 */
function main() {
  const input = readInput();
  const command = (input.tool_input || {}).command;
  if (typeof command !== "string" || !TEST_COMMAND.test(command) || command.includes("tools/with-env.mjs")) return;
  rewriteCommand(input, `${WRAPPER} ${command.trim()}`);
}

main();
