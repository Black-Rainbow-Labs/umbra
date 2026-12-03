// Project style rules for Python files, written in plain node. Reads style.json and blocks with
// the violations (exit 2): missing annotations, broad except clauses and mutable default
// arguments. Prints nothing when the files are clean or when there are no Python files.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, block, listFiles } from "./lib.mjs";

/**
 * Splits a parameter list at the commas that are not inside brackets.
 * @param text - the text between the parentheses of a def
 */
function splitParams(text) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if ("([{".includes(char)) depth += 1;
    if (")]}".includes(char)) depth -= 1;
    if (char === "," && depth === 0) { parts.push(current.trim()); current = ""; } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Collects the full signature of a def that starts on the given line (it may span lines).
 * @param lines - the lines of the file
 * @param start - index of the def line
 */
function signatureFrom(lines, start) {
  let text = "";
  let depth = 0;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i].replace(/#.*$/, "");
    text += `${line}\n`;
    for (const char of line) depth += char === "(" ? 1 : char === ")" ? -1 : 0;
    if (depth <= 0 && line.trimEnd().endsWith(":")) break;
  }
  return text;
}

/**
 * Checks the signature of one def: annotations on every parameter and the return, and no mutable defaults.
 * @param where - file:line for messages
 * @param signature - the signature text
 * @param style - the parsed style.json
 */
function signatureProblems(where, signature, style) {
  const match = /def\s+(\w+)\s*\(([\s\S]*)\)\s*(->[\s\S]*?)?:\s*$/.exec(signature.trimEnd());
  if (!match) return [];
  const problems = [];
  const params = splitParams(match[2]).filter((p) => p && p !== "*" && p !== "/" && !/^(self|cls)$/.test(p));
  for (const param of params) {
    const name = param.replace(/^\*+/, "").split(/[:=]/)[0].trim();
    if (style.require_annotations && !/^[^=]*:/.test(param)) problems.push(`${where}: parameter ${name} of ${match[1]} has no type annotation`);
    if (style.forbid_mutable_defaults && /=\s*(\[\]|\{\}|set\(\)|list\(\)|dict\(\))/.test(param)) problems.push(`${where}: parameter ${name} of ${match[1]} has a mutable default, use None`);
  }
  if (style.require_annotations && !match[3]) problems.push(`${where}: ${match[1]} has no return annotation (write -> None when it returns nothing)`);
  return problems;
}

/**
 * Checks one Python source text against the style rules and returns the problem lines.
 * @param file - relative file name for messages
 * @param text - the file content
 * @param style - the parsed style.json
 */
export function checkSource(file, text, style) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    if (/^\s*(async\s+)?def\s+\w+/.test(line)) problems.push(...signatureProblems(where, signatureFrom(lines, i), style));
    if (style.forbid_broad_except && /^\s*except\s*(:|\(?\s*(Base)?Exception\b)/.test(line)) problems.push(`${where}: broad except clause, name the specific exceptions (for example FileNotFoundError)`);
  });
  return problems;
}

/**
 * Checks every Python file under the configured paths.
 * @param root - the workspace folder
 */
export function checkProject(root) {
  const styleFile = path.join(root, "style.json");
  if (!fs.existsSync(styleFile)) return [];
  const style = JSON.parse(fs.readFileSync(styleFile, "utf8"));
  const prefixes = style.paths.map((p) => `${p}/`);
  const files = listFiles(root, (rel) => rel.endsWith(".py") && prefixes.some((p) => rel.startsWith(p)));
  return files.flatMap((rel) => checkSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), style));
}

/**
 * Hook entry: checks the project and blocks with the violations.
 */
function main() {
  readInput();
  const problems = checkProject(process.cwd());
  if (problems.length) block(`Style rules (style.json) found ${problems.length} problem(s):\n${problems.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
