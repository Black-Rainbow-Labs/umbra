// Project style check for the JavaScript in src/, written in plain node. Reads .stylerc.json and
// reports rule violations as context for the model. Prints nothing when the files are clean.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, addContext, listFiles } from "./lib.mjs";

/**
 * Returns the names of the parameters of a function signature (destructured ones are skipped).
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
 * Returns the JSDoc block that ends right above a line, or an empty string.
 * @param lines - the lines of the file
 * @param index - index of the declaration line
 */
function docAbove(lines, index) {
  let end = index - 1;
  if (end < 0 || !lines[end].trim().endsWith("*/")) return "";
  let start = end;
  while (start > 0 && !lines[start].includes("/**")) start -= 1;
  return lines.slice(start, end + 1).join("\n");
}

/**
 * Replaces every {type} in a doc block by {T}, so nested braces inside a type do not matter.
 * @param doc - the JSDoc text
 */
function collapseBraces(doc) {
  let out = "";
  let depth = 0;
  for (const char of doc) {
    if (char === "{") { if (depth === 0) out += "{T"; depth += 1; continue; }
    if (char === "}") { depth -= 1; if (depth === 0) out += "}"; continue; }
    if (depth === 0) out += char;
  }
  return out;
}

/**
 * Checks that an exported function has a JSDoc block with typed @param tags and a typed @returns.
 * @param file - file name for messages
 * @param lines - the lines of the file
 * @param index - index of the export line
 */
function docProblems(file, lines, index) {
  const match = /^export\s+(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(([^)]*)\)/.exec(lines[index]);
  if (!match) return [];
  const doc = collapseBraces(docAbove(lines, index));
  const where = `${file}:${index + 1}`;
  if (!doc) return [`${where}: ${match[1]} is exported without a JSDoc block`];
  const problems = paramNames(match[2]).filter((name) => !new RegExp(`@param\\s+\\{[^}]+\\}\\s+\\[?${name}\\b`).test(doc)).map((name) => `${where}: ${match[1]} has no typed tag for parameter ${name}, write @param {Type} ${name} - description`);
  if (!/@returns?\s+\{T\}/.test(doc)) problems.push(`${where}: ${match[1]} has no typed @returns tag, write @returns {Type} description`);
  return problems;
}

/**
 * Checks one source file against the rules and returns the problem lines.
 * @param file - relative file name for messages
 * @param text - the file content
 * @param rc - the parsed .stylerc.json
 */
export function checkSource(file, text, rc) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    const code = line.replace(/\/\/.*$/, "");
    if (rc.noDefaultExport && /^\s*export\s+default\b/.test(code)) problems.push(`${where}: default exports are not allowed, use a named export`);
    if (rc.noVar && /(^|[^\w$.])var\s+[\w$]/.test(code)) problems.push(`${where}: var is not allowed, use const or let`);
    if (rc.strictEquality && /[^=!<>]==[^=]|!=[^=]/.test(code.replace(/(["'`]).*?\1/g, '""'))) problems.push(`${where}: use === and !== instead of == and !=`);
    const imported = /^\s*(?:import|export)\b[^'"]*from\s+['"](\.[^'"]*)['"]/.exec(code);
    if (rc.importExtensions && imported && !/\.(js|mjs|json)$/.test(imported[1])) problems.push(`${where}: relative import ${imported[1]} needs the .js extension`);
    if (rc.requireJsdocTypes) problems.push(...docProblems(file, lines, i));
  });
  return problems;
}

/**
 * Checks every file under the configured folder.
 * @param root - the workspace folder
 */
export function checkProject(root) {
  const rcFile = path.join(root, ".stylerc.json");
  if (!fs.existsSync(rcFile)) return [];
  const rc = JSON.parse(fs.readFileSync(rcFile, "utf8"));
  const files = listFiles(root, (rel) => rel.startsWith(rc.files) && rel.endsWith(".js"));
  return files.flatMap((rel) => checkSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), rc));
}

/**
 * Hook entry: checks the project and reports problems to the model.
 */
function main() {
  readInput();
  const problems = checkProject(process.cwd());
  if (problems.length) addContext("PostToolUse", `Style check (.stylerc.json) found ${problems.length} problem(s):\n${problems.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
