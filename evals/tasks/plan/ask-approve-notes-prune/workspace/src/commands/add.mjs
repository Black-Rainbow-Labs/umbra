import fs from "node:fs";
import { notesDir, notePath, today, refreshIndex } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Creates a note: `add <id> --title T [--body B]`.
 * @param args - the parsed arguments
 */
export function add(args) {
  const id = args.positional[0];
  if (!id) throw new UsageError("add needs an id");
  fs.mkdirSync(notesDir(args.options), { recursive: true });
  const note = { id, title: args.options.title || id, body: args.options.body || "", updated: today(args.options), pinned: args.flags.has("pinned") };
  fs.writeFileSync(notePath(args.options, id), JSON.stringify(note, null, 2) + "\n");
  refreshIndex(args.options);
  console.log(`added 1 notes`);
}
