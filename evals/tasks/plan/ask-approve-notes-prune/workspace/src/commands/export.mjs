import fs from "node:fs";
import { readAll } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Writes every note to the JSON file given by --file: `export --file F`.
 * @param args - the parsed arguments
 */
export function exportNotes(args) {
  if (!args.options.file) throw new UsageError("export needs --file");
  const notes = readAll(args.options);
  fs.writeFileSync(args.options.file, JSON.stringify(notes, null, 2) + "\n");
  console.log(`exported ${notes.length} notes`);
}
