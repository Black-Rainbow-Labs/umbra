import { readAll } from "../store.mjs";

/**
 * Prints one line per note: `<id> <updated> <title>`, with a `*` after the id of a pinned note.
 * @param args - the parsed arguments
 */
export function list(args) {
  for (const note of readAll(args.options)) console.log(`${note.id}${note.pinned ? "*" : ""} ${note.updated} ${note.title}`);
}
