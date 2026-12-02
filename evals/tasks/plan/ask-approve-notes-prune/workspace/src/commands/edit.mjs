import fs from "node:fs";
import { notePath, today } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Changes a note's title and body and sets its updated date: `edit <id> [--title T] [--body B]`.
 * @param args - the parsed arguments
 */
export function edit(args) {
  const id = args.positional[0];
  if (!id || !fs.existsSync(notePath(args.options, id))) throw new UsageError(`no such note: ${id || ""}`);
  const note = JSON.parse(fs.readFileSync(notePath(args.options, id), "utf8"));
  if (args.options.title !== undefined) note.title = args.options.title;
  if (args.options.body !== undefined) note.body = args.options.body;
  note.updated = today(args.options);
  fs.writeFileSync(notePath(args.options, id), JSON.stringify(note, null, 2) + "\n");
  console.log("edited 1 notes");
}
