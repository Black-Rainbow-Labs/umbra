// Helpers shared by the hook scripts of the hooks tier. Each task copies this file to
// workspace/.hooks/lib.mjs. Scripts follow the Claude Code protocol: one JSON object on stdin,
// exit 2 with the reason on stderr to block, exit 0 with JSON on stdout to add context or rewrite.

import fs from "node:fs";
import path from "node:path";

/**
 * Reads the hook call from stdin. Returns an empty object when stdin is empty or not JSON.
 */
export function readInput() {
  try { return JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { return {}; }
}

/**
 * Returns the file path a tool call concerns: Claude Code uses file_path, Umbra and pi use path.
 * @param input - the hook call
 */
export function touchedPath(input) {
  const toolInput = input.tool_input || {};
  return toolInput.file_path ?? toolInput.path ?? null;
}

/**
 * Prints the JSON that adds text to the model's context.
 * @param eventName - SessionStart, UserPromptSubmit, PostToolUse, PostCompact or PreToolUse
 * @param text - the text for the model
 */
export function addContext(eventName, text) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: text } }));
}

/**
 * Blocks the call: writes the reason to stderr and exits 2.
 * @param reason - what happened and what is allowed instead
 */
export function block(reason) {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

/**
 * Prints the JSON that replaces the shell command of the call, keeping the other input fields.
 * @param input - the hook call
 * @param command - the replacement command
 */
export function rewriteCommand(input, command) {
  const updatedInput = { ...(input.tool_input || {}), command };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput } }));
}

/**
 * Lists files under a folder as paths with forward slashes relative to it, skipping tooling folders.
 * @param root - the folder to walk
 * @param keep - predicate on the relative path
 */
export function listFiles(root, keep = () => true) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".git", ".hooks"].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (keep(path.relative(root, full).split(path.sep).join("/"))) found.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  if (fs.existsSync(root)) walk(root);
  return found.sort();
}
