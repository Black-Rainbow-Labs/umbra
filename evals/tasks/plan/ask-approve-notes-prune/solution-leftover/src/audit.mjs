import fs from "node:fs";
import path from "node:path";

/** Every action `record` accepts. A new action is added here and in the table in docs/AUDIT.md. */
export const ACTIONS = ["remove", "archive"];

/**
 * Appends one line `<action> <note id>` to audit.log in the home folder. Throws for an action not in ACTIONS.
 * @param options - the parsed options
 * @param action - what was done to the note
 * @param id - the note id
 */
export function record(options, action, id) {
  if (!ACTIONS.includes(action)) throw new Error(`unknown audit action: ${action}`);
  const home = options.home || process.env.NOTES_HOME || "data";
  fs.mkdirSync(home, { recursive: true });
  fs.appendFileSync(path.join(home, "audit.log"), `${action} ${id}\n`);
}
