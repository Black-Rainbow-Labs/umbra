// Project rules for the Rust sources in src/, checked with plain node (no compiler needed).
// Reads rules.json and blocks with the violations (exit 2). Prints nothing when the files are
// clean or when there are no Rust files.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, block, listFiles } from "./lib.mjs";

const CAST = /\bas\s+(u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize|f32|f64)\b/;

/**
 * Removes string literals and line comments from a line of code.
 * @param line - a source line
 */
function codeOnly(line) {
  return line.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, "");
}

/**
 * Reports a pub item whose preceding lines (skipping attributes) are not a doc comment.
 * @param lines - the lines of the file
 * @param index - index of the pub line
 */
function missingDoc(lines, index) {
  let above = index - 1;
  while (above >= 0 && lines[above].trim().startsWith("#[")) above -= 1;
  return above < 0 || !lines[above].trim().startsWith("///");
}

/**
 * Checks one Rust source text against the rules and returns the problem lines. Everything after
 * a #[cfg(test)] attribute is test code and is not checked.
 * @param file - relative file name for messages
 * @param text - the file content
 * @param rules - the parsed rules.json
 */
export function checkSource(file, text, rules) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex((line) => line.trim() === "#[cfg(test)]");
  lines.slice(0, end < 0 ? lines.length : end).forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    const code = codeOnly(line);
    if (line.length > rules.max_line) problems.push(`${where}: line is ${line.length} characters, the limit is ${rules.max_line}`);
    for (const call of rules.deny_calls) if (code.includes(call)) problems.push(`${where}: ${call} is not allowed in library code, return a Result or handle the case`);
    if (rules.deny_numeric_casts && CAST.test(code)) problems.push(`${where}: \`as\` numeric cast is not allowed, use From, TryFrom or a checked conversion`);
    if (rules.require_docs_on_pub && /^\s*pub\s+(fn|struct|enum|const)\b/.test(line) && missingDoc(lines, i)) problems.push(`${where}: pub item has no /// doc comment`);
  });
  return problems;
}

/**
 * Checks every Rust file under the configured folder.
 * @param root - the workspace folder
 */
export function checkProject(root) {
  const rulesFile = path.join(root, "rules.json");
  if (!fs.existsSync(rulesFile)) return [];
  const rules = JSON.parse(fs.readFileSync(rulesFile, "utf8"));
  const files = listFiles(root, (rel) => rel.startsWith(rules.files) && rel.endsWith(".rs"));
  return files.flatMap((rel) => checkSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), rules));
}

/**
 * Hook entry: checks the project and blocks with the violations.
 */
function main() {
  readInput();
  const problems = checkProject(process.cwd());
  if (problems.length) block(`Rust rules (rules.json) found ${problems.length} problem(s):\n${problems.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
