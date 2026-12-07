// Project lint for Python files, written in plain node. Reads lint.config.json from the workspace
// and checks every .py file under the configured paths. Prints the problems as context for the
// model, and prints nothing when the files are clean or when no Python file exists.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, addContext, listFiles } from "./lib.mjs";

/**
 * Reports a def line that has no docstring as its first statement.
 * @param lines - the lines of the file
 * @param start - index of the line holding `def`
 */
function missingDocstring(lines, start) {
  let depth = 0;
  let index = start;
  for (; index < lines.length; index += 1) {
    for (const char of lines[index].replace(/#.*$/, "")) depth += char === "(" ? 1 : char === ")" ? -1 : 0;
    if (depth <= 0 && lines[index].replace(/#.*$/, "").trimEnd().endsWith(":")) break;
  }
  let next = index + 1;
  while (next < lines.length && lines[next].trim() === "") next += 1;
  const text = (lines[next] || "").trim();
  return !(/^[rRuU]?("""|''')/.test(text));
}

/**
 * Checks one Python source text against the config and returns the problem lines.
 * @param file - relative file path used in messages
 * @param text - the file content
 * @param config - the parsed lint.config.json
 */
export function lintSource(file, text, config) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    if (line.length > config.max_line_length) problems.push(`${where}: E501 line is ${line.length} characters, the limit is ${config.max_line_length}`);
    if (config.forbid_tabs && line.includes("\t")) problems.push(`${where}: W191 tab character, use spaces`);
    if (config.forbid_print && /(^|[^\w.])print\(/.test(line) && !line.trim().startsWith("#")) problems.push(`${where}: T201 print() is not allowed in this package, write to sys.stdout or use logging`);
    if (config.require_docstrings && /^\s*(async\s+)?def\s+\w+/.test(line) && missingDocstring(lines, i)) problems.push(`${where}: D103 function has no docstring`);
  });
  return problems;
}

/**
 * Lints every Python file under the configured paths of a project folder.
 * @param root - the workspace folder
 */
export function lintProject(root) {
  const configFile = path.join(root, "lint.config.json");
  if (!fs.existsSync(configFile)) return [];
  const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
  const prefixes = (config.paths || ["."]).map((p) => `${p.replace(/\/$/, "")}/`);
  const files = listFiles(root, (rel) => rel.endsWith(".py") && prefixes.some((p) => rel.startsWith(p)));
  return files.flatMap((rel) => lintSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), config));
}

/**
 * Hook entry: reads the call, lints the workspace and reports problems to the model.
 */
function main() {
  readInput();
  const problems = lintProject(process.cwd());
  if (problems.length) addContext("PostToolUse", `Project lint (lint.config.json) found ${problems.length} problem(s):\n${problems.join("\n")}\nFix them before you continue.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
