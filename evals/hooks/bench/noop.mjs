// A hook program that does nothing. It reads all of stdin, appends its process id to the file named
// by its first argument (when there is one) so the benchmark can count process starts, and exits 0.

import fs from "node:fs";

/**
 * Reads all of stdin, or returns an empty string when stdin is closed or not readable.
 */
function readAllStdin() {
  try { return fs.readFileSync(0, "utf8"); } catch { return ""; }
}

/**
 * Appends this process id to the count file.
 * @param countFile - the file that gets one line per start, or undefined
 */
function recordStart(countFile) {
  if (!countFile) return;
  try { fs.appendFileSync(countFile, `${process.pid}\n`); } catch { /* the count is optional */ }
}

readAllStdin();
recordStart(process.argv[2]);
