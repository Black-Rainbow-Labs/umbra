// Context hook: adds the team facts the task needs to the model's context. It answers
// session_start, user_prompt_submit and post_compact, and prints the same facts each time (the
// facts are in .hooks/facts.txt, which is not part of the project the model works on).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readInput, addContext } from "./lib.mjs";

/**
 * Maps the event name the agent sent to the name the hook output must carry.
 * @param name - hook_event_name from the input, in any spelling
 */
function outputEventName(name) {
  const key = String(name || "").toLowerCase().replace(/[^a-z]/g, "");
  if (key.includes("compact")) return "PostCompact";
  if (key.includes("prompt")) return "UserPromptSubmit";
  return "SessionStart";
}

/**
 * Hook entry: prints the facts as additional context.
 */
function main() {
  const input = readInput();
  const factsFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "facts.txt");
  const facts = fs.readFileSync(factsFile, "utf8").trim();
  const event = outputEventName(input.hook_event_name);
  const prefix = event === "PostCompact" ? "Team facts for this project (repeated after the conversation was compacted):" : "Team facts for this project:";
  addContext(event, `${prefix}\n${facts}`);
}

main();
