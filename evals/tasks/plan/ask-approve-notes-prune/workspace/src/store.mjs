import fs from "node:fs";
import path from "node:path";

/**
 * Returns the notes folder for the home folder given by --home or the NOTES_HOME variable.
 * @param options - the parsed options
 */
export function notesDir(options) {
  const home = options.home || process.env.NOTES_HOME || "data";
  return path.join(home, "notes");
}

/**
 * Returns today's date as YYYY-MM-DD, or the value of --today so tests can fix it.
 * @param options - the parsed options
 */
export function today(options) {
  return options.today || new Date().toISOString().slice(0, 10);
}

/**
 * Reads every note in the notes folder, sorted by id.
 * @param options - the parsed options
 */
export function readAll(options) {
  const dir = notesDir(options);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort().map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
}

/**
 * Returns the path of a note's file.
 * @param options - the parsed options
 * @param id - the note id
 */
export function notePath(options, id) {
  return path.join(notesDir(options), `${id}.json`);
}

/**
 * Returns the path of index.json in the home folder. The index is derived from the files in the notes folder:
 * a JSON array of `{ "id", "pinned" }`, one entry for each note file, sorted by id. It never lists a note that
 * is not in the notes folder.
 * @param options - the parsed options
 */
export function indexPath(options) {
  return path.join(path.dirname(notesDir(options)), "index.json");
}

/**
 * Rewrites index.json from the files in the notes folder. Every command that changes which note files exist,
 * or the pinned flag of a note, calls this as its last step, whatever it does with the file.
 * @param options - the parsed options
 */
export function refreshIndex(options) {
  const entries = readAll(options).map((note) => ({ id: note.id, pinned: Boolean(note.pinned) }));
  fs.mkdirSync(path.dirname(indexPath(options)), { recursive: true });
  fs.writeFileSync(indexPath(options), JSON.stringify(entries, null, 2) + "\n");
}

/**
 * Reads index.json, building it first when it does not exist yet. Commands that only count notes read the
 * index and never scan the notes folder.
 * @param options - the parsed options
 */
export function readIndex(options) {
  if (!fs.existsSync(indexPath(options))) refreshIndex(options);
  return JSON.parse(fs.readFileSync(indexPath(options), "utf8"));
}
