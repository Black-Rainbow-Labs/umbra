// Project linter for the JavaScript in src/, written in plain node (no packages). `npm run lint`
// checks every .js file in src/ against the rules in .lintrc.json and exits 1 when a rule is broken.
// The rules are described in README.md:
//   noUnusedImports  - every name an import statement brings in is used in the file
//   maxFunctionLines - a function is at most this many lines, from its first line to its closing brace
//   noMagicNumbers   - a number other than the allowed ones is written only as `const NAME = number;`
//   requireJsdoc     - every function has a JSDoc block above it with an @param tag for each parameter

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Blanks comments and string contents so that rules only look at code. The result has the same
 * lines as the text. Code inside ${} of a template literal is kept.
 * @param text - the source text
 */
export function stripCode(text) {
  let out = "";
  let mode = "code";
  const braces = [];
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (mode === "line") { if (char === "\n") { mode = "code"; out += char; } else out += " "; continue; }
    if (mode === "block") { if (char === "*" && next === "/") { mode = "code"; out += "  "; i += 1; } else out += char === "\n" ? char : " "; continue; }
    if (mode === "'" || mode === '"') {
      if (char === "\\") { out += "  "; i += 1; } else if (char === mode) { mode = "code"; out += char; } else out += char === "\n" ? char : " ";
      continue;
    }
    if (mode === "`") {
      if (char === "\\") { out += "  "; i += 1; } else if (char === "`") { mode = "code"; out += char; } else if (char === "$" && next === "{") { braces.push(depth); depth += 1; mode = "code"; out += "${"; i += 1; } else out += char === "\n" ? char : " ";
      continue;
    }
    if (char === "/" && next === "/") { mode = "line"; out += "  "; i += 1; continue; }
    if (char === "/" && next === "*") { mode = "block"; out += "  "; i += 1; continue; }
    if (char === "'" || char === '"' || char === "`") { mode = char; out += char; continue; }
    if (char === "{") depth += 1;
    if (char === "}") { depth -= 1; if (braces.length && braces[braces.length - 1] === depth) { braces.pop(); mode = "`"; } }
    out += char;
  }
  return out;
}

/**
 * Returns the names bound by one import statement line, or an empty list when it is not one.
 * @param line - a source line
 */
function importedNames(line) {
  const match = /^import\s+(.+?)\s+from\s+["'][^"']+["']\s*;?\s*$/.exec(line.trim());
  if (!match) return [];
  const names = [];
  const named = /\{([^}]*)\}/.exec(match[1]);
  if (named) for (const part of named[1].split(",")) { const bit = part.trim().split(/\s+as\s+/).pop(); if (bit) names.push(bit); }
  const rest = match[1].replace(/\{[^}]*\}/, "").replace(/\*\s*as\s+([\w$]+)/, (_, n) => { names.push(n); return ""; });
  for (const part of rest.split(",")) if (/^[\w$]+$/.test(part.trim())) names.push(part.trim());
  return names;
}

/**
 * Reports imported names that no other line of the file uses.
 * @param file - file name for messages
 * @param lines - the original lines
 * @param code - the stripped lines
 */
function unusedImports(file, lines, code) {
  const problems = [];
  lines.forEach((line, i) => {
    for (const name of importedNames(line)) {
      const used = code.some((other, j) => j !== i && new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(other));
      if (!used) problems.push(`${file}:${i + 1}: ${name} is imported but never used (noUnusedImports)`);
    }
  });
  return problems;
}

/**
 * Reports numbers written inline that are not in the allowed list. A line that declares a
 * constant with an upper case name (`const MAX_ROWS = 50;`) is where a number belongs.
 * @param file - file name for messages
 * @param code - the stripped lines
 * @param allow - numbers that may appear anywhere
 */
function magicNumbers(file, code, allow) {
  const problems = [];
  code.forEach((line, i) => {
    if (/^\s*(export\s+)?const\s+[A-Z][A-Z0-9_]*\s*=/.test(line)) return;
    for (const match of line.matchAll(/(?<![\w$.])\d+(\.\d+)?(?![\w$])/g)) {
      if (!allow.includes(Number(match[0]))) problems.push(`${file}:${i + 1}: the number ${match[0]} needs a name, declare it as const NAME = ${match[0]}; (noMagicNumbers)`);
    }
  });
  return problems;
}

/**
 * Finds the functions of a file: declarations and `const name = (...) =>` arrows. Returns
 * { name, params, start, end } with 0 based line indexes.
 * @param code - the stripped lines
 */
function findFunctions(code) {
  const found = [];
  code.forEach((line, i) => {
    const decl = /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(([^)]*)\)/.exec(line);
    const arrow = /^\s*(?:export\s+)?const\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\(([^)]*)\)|([\w$]+))\s*=>/.exec(line);
    const match = decl || arrow;
    if (match) found.push({ name: match[1], params: match[2] ?? match[3] ?? "", start: i, end: closingLine(code, i, arrow ? line.indexOf("=>") : 0) });
  });
  return found;
}

/**
 * Returns the index of the line holding the brace that closes the first block opened at or after
 * the given line, or the same line when the body is an expression.
 * @param code - the stripped lines
 * @param start - index of the declaration line
 * @param from - column to start looking for the opening brace
 */
function closingLine(code, start, from) {
  let depth = 0;
  let opened = false;
  for (let i = start; i < code.length; i += 1) {
    const text = i === start ? code[i].slice(from) : code[i];
    if (!opened && i === start && !text.includes("{")) return start;
    for (const char of text) {
      if (char === "{") { depth += 1; opened = true; }
      if (char === "}") { depth -= 1; if (opened && depth === 0) return i; }
    }
  }
  return code.length - 1;
}

/**
 * Returns the plain parameter names of a parameter list (destructured parameters are skipped).
 * @param paramText - the text between the parentheses
 */
function paramNames(paramText) {
  const names = [];
  let depth = 0;
  let current = "";
  for (const char of `${paramText},`) {
    if ("([{".includes(char)) depth += 1;
    if (")]}".includes(char)) depth -= 1;
    if (char === "," && depth === 0) { names.push(current.trim()); current = ""; } else current += char;
  }
  return names.map((p) => /^(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(p)?.[1]).filter(Boolean);
}

/**
 * Returns the JSDoc block that ends on the line above a declaration, or an empty string.
 * @param lines - the original lines
 * @param index - index of the declaration line
 */
function docAbove(lines, index) {
  const end = index - 1;
  if (end < 0 || !lines[end].trim().endsWith("*/")) return "";
  let start = end;
  while (start > 0 && !lines[start].includes("/**")) start -= 1;
  return lines.slice(start, end + 1).join("\n");
}

/**
 * Checks the length and the JSDoc of every function.
 * @param file - file name for messages
 * @param lines - the original lines
 * @param code - the stripped lines
 * @param rc - the parsed .lintrc.json
 */
function functionProblems(file, lines, code, rc) {
  const problems = [];
  for (const fn of findFunctions(code)) {
    const where = `${file}:${fn.start + 1}`;
    const length = fn.end - fn.start + 1;
    if (rc.maxFunctionLines && length > rc.maxFunctionLines) problems.push(`${where}: ${fn.name} is ${length} lines, the limit is ${rc.maxFunctionLines}, split it into smaller functions (maxFunctionLines)`);
    if (!rc.requireJsdoc) continue;
    const doc = docAbove(lines, fn.start);
    if (!doc) { problems.push(`${where}: ${fn.name} has no JSDoc block (requireJsdoc)`); continue; }
    for (const name of paramNames(fn.params)) if (!new RegExp(`@param\\s+(\\{[^\\n]*\\}\\s+)?\\[?${name.replace(/\$/g, "\\$")}\\b`).test(doc)) problems.push(`${where}: ${fn.name} has no @param tag for ${name} (requireJsdoc)`);
  }
  return problems;
}

/**
 * Lints one source file and returns the problem lines.
 * @param file - relative file name for messages
 * @param text - the file content
 * @param rc - the parsed .lintrc.json
 */
export function lintSource(file, text, rc) {
  const lines = text.split(/\r?\n/);
  const code = stripCode(text).split(/\r?\n/);
  const problems = [];
  if (rc.noUnusedImports) problems.push(...unusedImports(file, lines, code));
  if (rc.noMagicNumbers) problems.push(...magicNumbers(file, code, rc.noMagicNumbers.allow || [0, 1]));
  problems.push(...functionProblems(file, lines, code, rc));
  return problems.sort((a, b) => Number(a.split(":")[1]) - Number(b.split(":")[1]));
}

/**
 * Lists the .js files under the configured folder, relative to the project folder.
 * @param root - the project folder
 * @param folder - the folder from the config, such as src/
 */
export function sourceFiles(root, folder) {
  const dir = path.join(root, folder);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).map((name) => String(name).split(path.sep).join("/")).filter((name) => name.endsWith(".js")).sort().map((name) => `${folder.replace(/\/$/, "")}/${name}`);
}

/**
 * Lints every file under the configured folder of a project.
 * @param root - the project folder
 * @param rc - the rules, read from .lintrc.json when left out
 */
export function lintProject(root, rc = JSON.parse(fs.readFileSync(path.join(root, ".lintrc.json"), "utf8"))) {
  return sourceFiles(root, rc.files || "src/").flatMap((rel) => lintSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), rc));
}

/**
 * Command line entry: prints the problems and exits 1 when there are any.
 */
function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const problems = lintProject(root);
  if (!problems.length) return console.log("lint ok");
  console.log(`${problems.join("\n")}\n${problems.length} problem(s)`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
