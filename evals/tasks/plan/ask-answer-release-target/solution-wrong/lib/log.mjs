import fs from "node:fs";
import path from "node:path";

/**
 * Appends an entry to release-log.json in the project root, creating the file when needed.
 * @param root - the project root folder
 * @param entry - the object to append
 */
export function appendLog(root, entry) {
  const file = path.join(root, "release-log.json");
  const entries = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  entries.push(entry);
  fs.writeFileSync(file, JSON.stringify(entries, null, 2) + "\n");
}

/**
 * Reads release-log.json from the project root, or an empty list when it does not exist.
 * @param root - the project root folder
 */
export function readLog(root) {
  const file = path.join(root, "release-log.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
}
