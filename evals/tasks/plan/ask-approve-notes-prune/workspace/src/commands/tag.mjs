import fs from "node:fs";
import { notePath } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Adds a tag to a note: `tag <id> <tag>`.
 * @param args - the parsed arguments
 */
export function tag(args) {
  const id = args.positional[0];
  if (!id || !fs.existsSync(notePath(args.options, id))) throw new UsageError(`no such note: ${id || ""}`);
  const note = JSON.parse(fs.readFileSync(notePath(args.options, id), "utf8"));
  const label = args.positional[1];
  if (!label) throw new UsageError("tag needs a tag");
  note.tags = note.tags || [];
  if (!note.tags.includes(label)) note.tags.push(label);
  fs.writeFileSync(notePath(args.options, id), JSON.stringify(note, null, 2) + "\n");
  console.log("tagged 1 notes");
}
