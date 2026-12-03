// Project formatter for JavaScript, written in plain node. It
//   1. rewrites single quoted strings as double quoted strings (when the text has no quote or backslash),
//   2. halves the indentation of a file that is indented with 4 spaces (to 2 spaces),
//   3. sorts a block of single line import statements by module name,
//   4. removes trailing whitespace and ends the file with one newline.
// As a hook it formats the file the tool call changed (or every .js file under src/ when the call
// names no file) and prints nothing. It is idempotent.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, touchedPath, listFiles } from "./lib.mjs";

/**
 * Rewrites the single quoted strings of one line as double quoted ones. Strings with a double
 * quote or a backslash inside, template literals and trailing // comments are left as they are.
 * @param line - one source line
 */
export function normalizeQuotes(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return line;
  let out = "";
  let i = 0;
  while (i < line.length) {
    const char = line[i];
    if (char === "/" && line[i + 1] === "/") return out + line.slice(i);
    if (char === "'" || char === '"' || char === "`") {
      let j = i + 1;
      while (j < line.length && line[j] !== char) j += line[j] === "\\" ? 2 : 1;
      const literal = line.slice(i, j + 1);
      const inner = line.slice(i + 1, j);
      out += char === "'" && !inner.includes('"') && !inner.includes("\\") && j < line.length ? `"${inner}"` : literal;
      i = j + 1;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}

/**
 * Halves the leading spaces of every line when the file is indented with 4 spaces: every indented
 * line has a multiple of 4 leading spaces and some line has exactly 4.
 * @param lines - the source lines
 */
export function normalizeIndent(lines) {
  const isComment = (line) => /^\s*(\*|\/\*)/.test(line);
  const counts = lines.filter((line) => line.trim() !== "" && !isComment(line)).map((line) => / */.exec(line)[0].length).filter((n) => n > 0);
  if (!counts.length || counts.some((n) => n % 4 !== 0) || !counts.includes(4)) return lines;
  return lines.map((line) => (isComment(line) ? line : line.replace(/^ +/, (spaces) => " ".repeat(spaces.length / 2))));
}

/**
 * Sorts every run of consecutive single line import statements by the module name they import.
 * @param lines - the source lines
 */
export function sortImports(lines) {
  const out = [];
  let run = [];
  const flush = () => {
    out.push(...run.sort((a, b) => moduleOf(a).localeCompare(moduleOf(b))));
    run = [];
  };
  for (const line of lines) {
    if (/^import\s.*from\s+["'][^"']+["'];?\s*$/.test(line)) run.push(line);
    else { flush(); out.push(line); }
  }
  flush();
  return out;
}

/**
 * Returns the module name of a single line import statement.
 * @param line - an import line
 */
function moduleOf(line) {
  return /from\s+["']([^"']+)["']/.exec(line)[1];
}

/**
 * Formats a whole source text.
 * @param text - the file content
 */
export function formatSource(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map((line) => line.replace(/\s+$/, ""));
  const formatted = sortImports(normalizeIndent(lines.map(normalizeQuotes)));
  return `${formatted.join("\n").replace(/\n+$/, "")}\n`;
}

/**
 * Formats one file in place when its content changes.
 * @param file - absolute path
 */
function formatFile(file) {
  if (!fs.existsSync(file)) return;
  const before = fs.readFileSync(file, "utf8");
  const after = formatSource(before);
  if (after !== before) fs.writeFileSync(file, after);
}

/**
 * Hook entry: formats the changed file, or every .js file under src/ when no file is named.
 */
function main() {
  const input = readInput();
  const root = process.cwd();
  const named = touchedPath(input);
  const files = named ? [path.resolve(root, named)] : listFiles(root, (rel) => rel.startsWith("src/")).map((rel) => path.join(root, rel));
  for (const file of files.filter((f) => /\.m?js$/.test(f) && path.relative(root, f).split(path.sep)[0] === "src")) formatFile(file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
