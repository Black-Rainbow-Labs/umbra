// A persistent hook program that does nothing. It appends its process id to the file named by its
// first argument when it starts, answers every JSON line on stdin with `{}`, and when stdin closes
// appends the number of lines it answered, so the benchmark can check both counts.

import fs from "node:fs";

const countFile = process.argv[2];
let answered = 0;
let pending = "";

/**
 * Appends one line to the count file, when there is one.
 * @param text - the line
 */
function record(text) {
  if (!countFile) return;
  try { fs.appendFileSync(countFile, `${text}\n`); } catch { /* the count is optional */ }
}

/**
 * Answers every complete line in the text read so far.
 * @param chunk - the newest text from stdin
 */
function answerLines(chunk) {
  pending += chunk;
  let at;
  while ((at = pending.indexOf("\n")) >= 0) {
    const line = pending.slice(0, at);
    pending = pending.slice(at + 1);
    if (!line.trim()) continue;
    answered += 1;
    process.stdout.write("{}\n");
  }
}

record(String(process.pid));
process.stdin.setEncoding("utf8");
process.stdin.on("data", answerLines);
process.stdin.on("end", () => record(`answered ${answered}`));
