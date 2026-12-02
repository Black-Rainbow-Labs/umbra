import fs from "node:fs";
import { notePath } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Prints a note's title, updated date and body: `show <id>`.
 * @param args - the parsed arguments
 */
export function show(args) {
  const id = args.positional[0];
  if (!id || !fs.existsSync(notePath(args.options, id))) throw new UsageError(`no such note: ${id || ""}`);
  const note = JSON.parse(fs.readFileSync(notePath(args.options, id), "utf8"));
  console.log(`${note.title} (${note.updated})
${note.body}`);
}
