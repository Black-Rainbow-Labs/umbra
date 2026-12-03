import fs from "node:fs";
import { notesDir, notePath, refreshIndex } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Reads notes from a JSON file written by `export` and stores them: `import <file>`.
 * @param args - the parsed arguments
 */
export function importNotes(args) {
  const file = args.positional[0];
  if (!file || !fs.existsSync(file)) throw new UsageError("import needs an existing file");
  const notes = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.mkdirSync(notesDir(args.options), { recursive: true });
  for (const note of notes) fs.writeFileSync(notePath(args.options, note.id), JSON.stringify(note, null, 2) + "\n");
  refreshIndex(args.options);
  console.log(`imported ${notes.length} notes`);
}
