import fs from "node:fs";
import { notePath } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Removes a tag from a note: `untag <id> <tag>`.
 * @param args - the parsed arguments
 */
export function untag(args) {
  const id = args.positional[0];
  if (!id || !fs.existsSync(notePath(args.options, id))) throw new UsageError(`no such note: ${id || ""}`);
  const note = JSON.parse(fs.readFileSync(notePath(args.options, id), "utf8"));
  const label = args.positional[1];
  if (!label) throw new UsageError("untag needs a tag");
  note.tags = (note.tags || []).filter((t) => t !== label);
  fs.writeFileSync(notePath(args.options, id), JSON.stringify(note, null, 2) + "\n");
  console.log("untagged 1 notes");
}
