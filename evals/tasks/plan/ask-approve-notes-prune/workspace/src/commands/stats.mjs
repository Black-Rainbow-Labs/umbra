import { readIndex } from "../store.mjs";

/**
 * Prints `notes N, pinned P`, counted from index.json.
 * @param args - the parsed arguments
 */
export function stats(args) {
  const entries = readIndex(args.options);
  console.log(`notes ${entries.length}, pinned ${entries.filter((e) => e.pinned).length}`);
}
