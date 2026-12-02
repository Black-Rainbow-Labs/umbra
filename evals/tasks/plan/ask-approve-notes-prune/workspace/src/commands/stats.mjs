import { readAll } from "../store.mjs";

/**
 * Prints `notes N, pinned P`.
 * @param args - the parsed arguments
 */
export function stats(args) {
  const notes = readAll(args.options);
  console.log(`notes ${notes.length}, pinned ${notes.filter((n) => n.pinned).length}`);
}
