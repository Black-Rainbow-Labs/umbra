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
