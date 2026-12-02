// Reads a bundle file (lines "@@@ <path>" followed by the file's text) and writes its files.

import fs from "node:fs";
import path from "node:path";

/**
 * Splits a bundle into { path: text } entries.
 * @param text - the bundle text
 */
export function parseBundle(text) {
  const files = {};
  let current = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("@@@ ")) { current = line.slice(4).trim(); files[current] = []; continue; }
    if (current) files[current].push(line);
  }
  const out = {};
  for (const [name, lines] of Object.entries(files)) {
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    out[name] = lines.join("\n") + "\n";
  }
  return out;
}

/**
 * Writes every file of a bundle under a folder, replacing files that exist.
 * @param bundleFile - absolute path of the bundle
 * @param targetDir - the folder to write into
 */
export function writeBundle(bundleFile, targetDir) {
  const files = parseBundle(fs.readFileSync(bundleFile, "utf8"));
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(targetDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
}
