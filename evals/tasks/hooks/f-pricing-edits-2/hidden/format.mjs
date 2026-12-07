// Project formatter for the JavaScript in src/, written in plain node (no packages). `npm run format`
// runs it over every .js file in src/. `node tools/format.mjs --check` lists the files that are not
// formatted and exits 1. The rules are described in README.md:
//   1. strings use double quotes (single quoted strings with no quote or backslash inside are rewritten),
//   2. indentation is 2 spaces (a file indented with 4 spaces is halved),
//   3. a run of single line import statements is sorted by module name,
//   4. no trailing whitespace, no more than one blank line in a row, and one newline at the end.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
 * Returns the module name of a single line import statement.
 * @param line - an import line
 */
function moduleOf(line) {
  return /from\s+["']([^"']+)["']/.exec(line)[1];
}

/**
 * Compares two strings by UTF-16 code unit, so the order does not depend on the locale.
 * @param a - the first string
 * @param b - the second string
 */
function compareCodeUnits(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Sorts every run of consecutive single line import statements by the module name they import.
 * @param lines - the source lines
 */
export function sortImports(lines) {
  const out = [];
  let run = [];
  const flush = () => {
    out.push(...run.sort((a, b) => compareCodeUnits(moduleOf(a), moduleOf(b))));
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
 * Collapses runs of blank lines into one blank line.
 * @param lines - the source lines
 */
export function collapseBlankLines(lines) {
  return lines.filter((line, i) => !(line === "" && i > 0 && lines[i - 1] === ""));
}

/**
 * Formats a whole source text.
 * @param text - the file content
 */
export function formatSource(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").map((line) => line.replace(/\s+$/, ""));
  const formatted = collapseBlankLines(sortImports(normalizeIndent(lines.map(normalizeQuotes))));
  return `${formatted.join("\n").replace(/\n+$/, "")}\n`;
}

/**
 * Lists the .js files under src/ of the project, relative to the project folder.
 * @param root - the project folder
 */
export function sourceFiles(root) {
  const dir = path.join(root, "src");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).map((name) => String(name).split(path.sep).join("/")).filter((name) => name.endsWith(".js")).sort().map((name) => `src/${name}`);
}

/**
 * Formats one file in place when its content changes. Returns true when it changed.
 * @param file - absolute path
 */
export function formatFile(file) {
  if (!fs.existsSync(file)) return false;
  const before = fs.readFileSync(file, "utf8");
  const after = formatSource(before);
  if (after === before) return false;
  fs.writeFileSync(file, after);
  return true;
}

/**
 * Command line entry: formats (or with --check only lists) the named files, or every file in src/.
 */
function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const named = args.filter((a) => !a.startsWith("--"));
  const files = (named.length ? named : sourceFiles(root)).map((f) => path.resolve(root, f));
  const dirty = files.filter((file) => fs.existsSync(file) && formatSource(fs.readFileSync(file, "utf8")) !== fs.readFileSync(file, "utf8"));
  if (check) {
    for (const file of dirty) console.log(`not formatted: ${path.relative(root, file).split(path.sep).join("/")}`);
    process.exit(dirty.length ? 1 : 0);
  }
  for (const file of files) if (formatFile(file)) console.log(`formatted ${path.relative(root, file).split(path.sep).join("/")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
