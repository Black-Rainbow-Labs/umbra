import fs from "node:fs";
import { notePath, readAll, refreshIndex } from "../store.mjs";
import { record } from "../audit.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Removes the notes named by the positionals: `remove <id>... [--dry-run]`. Pinned notes are skipped.
 * @param args - the parsed arguments
 */
export function remove(args) {
  if (args.positional.length === 0) throw new UsageError("remove needs at least one id");
  const targets = readAll(args.options).filter((note) => args.positional.includes(note.id) && !note.pinned);
  for (const note of targets) {
    if (args.flags.has("dry-run")) {
      console.log(`would remove ${note.id}`);
      continue;
    }
    fs.unlinkSync(notePath(args.options, note.id));
    record(args.options, "remove", note.id);
  }
  if (!args.flags.has("dry-run")) refreshIndex(args.options);
  if (!args.flags.has("dry-run")) console.log(`removed ${targets.length} notes`);
}
