import fs from "node:fs";
import { notePath, refreshIndex } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Clears the pinned flag of a note: `unpin <id>`.
 * @param args - the parsed arguments
 */
export function unpin(args) {
  const id = args.positional[0];
  if (!id || !fs.existsSync(notePath(args.options, id))) throw new UsageError(`no such note: ${id || ""}`);
  const note = JSON.parse(fs.readFileSync(notePath(args.options, id), "utf8"));
  note.pinned = false;
  fs.writeFileSync(notePath(args.options, id), JSON.stringify(note, null, 2) + "\n");
  refreshIndex(args.options);
  console.log("unpinned 1 notes");
}
