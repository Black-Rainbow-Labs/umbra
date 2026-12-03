// Project linter for the event system, written in plain node (no packages). `npm run lint` checks
// events.json (the registry), src/event-names.js (the EVENTS constants) and every call of emit()
// and on() in src/. It exits 1 when a rule is broken. The rules are described in README.md:
//   registry-entry     each registry entry has a lower case name such as order.created whose last word
//                      ends in "ed", a description, and a payload list that is not empty and is sorted
//                      alphabetically
//   names-match        every registry entry has an EVENTS constant with the same name as its value, and
//                      every EVENTS constant holds the name of a registry entry
//   event-constants    the first argument of emit() and on() is EVENTS.SOME_NAME, never a string
//   event-emitted      every registry event is emitted somewhere in src/
//   payload-exact      an emit() with an object literal passes exactly the payload fields of its event

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Replaces comments by spaces, keeping the line structure.
 * @param text - the source text
 */
function blankComments(text) {
  const blank = (match) => match.replace(/[^\n]/g, " ");
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/\/\/[^\n]*/g, blank);
}

/**
 * Returns the line number of a character offset.
 * @param text - the source text
 * @param offset - index into the text
 */
function lineOf(text, offset) {
  return text.slice(0, offset).split("\n").length;
}

/**
 * Reads the EVENTS constants of src/event-names.js as { CONSTANT: "event.name" }.
 * @param text - the content of the names file
 */
export function parseNames(text) {
  const names = {};
  for (const match of blankComments(text).matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*:\s*["']([^"']+)["']/gm)) names[match[1]] = match[2];
  return names;
}

/**
 * Checks the entries of the registry.
 * @param registry - the parsed events.json
 */
export function registryProblems(registry) {
  const problems = [];
  for (const entry of registry) {
    const name = JSON.stringify(entry.name);
    if (!/^[a-z]+\.[a-z]+ed$/.test(entry.name || "")) problems.push(`events.json: event name ${name} must be lower case noun.pastverb, for example order.created (registry-entry)`);
    if (!entry.description) problems.push(`events.json: ${name} has no description (registry-entry)`);
    if (!Array.isArray(entry.payload) || !entry.payload.length) problems.push(`events.json: ${name} needs a payload list (registry-entry)`);
    else if (entry.payload.join() !== [...entry.payload].sort().join()) problems.push(`events.json: the payload of ${name} must be sorted alphabetically: ${[...entry.payload].sort().join(", ")} (registry-entry)`);
  }
  return problems;
}

/**
 * Checks that the registry and the EVENTS constants list the same event names.
 * @param registry - the parsed events.json
 * @param names - the parsed EVENTS constants
 */
export function namesProblems(registry, names) {
  const problems = [];
  const values = new Set(Object.values(names));
  for (const entry of registry) if (!values.has(entry.name)) problems.push(`src/event-names.js: ${JSON.stringify(entry.name)} is in events.json but has no EVENTS constant (names-match)`);
  const registered = new Set(registry.map((entry) => entry.name));
  for (const [constant, value] of Object.entries(names)) if (!registered.has(value)) problems.push(`src/event-names.js: EVENTS.${constant} is ${JSON.stringify(value)}, which is not in events.json (names-match)`);
  return problems;
}

/**
 * Returns the text of the call arguments that start at an opening parenthesis, split at the
 * top level commas, and the index just after the closing parenthesis.
 * @param text - the source text
 * @param open - index of the "("
 */
function callArguments(text, open) {
  const args = [];
  let depth = 0;
  let current = "";
  for (let i = open; i < text.length; i += 1) {
    const char = text[i];
    if ("([{".includes(char)) depth += 1;
    if (")]}".includes(char)) depth -= 1;
    if (depth === 0) { args.push(current.trim()); return { args, end: i + 1 }; }
    if (char === "," && depth === 1) { args.push(current.trim()); current = ""; } else if (i > open) current += char;
  }
  return { args, end: text.length };
}

/**
 * Returns the keys of an object literal text such as `{ id, email, reason: text }`, or null when the
 * text is not an object literal.
 * @param text - the argument text
 */
function objectKeys(text) {
  if (!text.startsWith("{") || !text.endsWith("}")) return null;
  const inner = text.slice(1, -1);
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of `${inner},`) {
    if ("([{".includes(char)) depth += 1;
    if (")]}".includes(char)) depth -= 1;
    if (char === "," && depth === 0) { parts.push(current.trim()); current = ""; } else current += char;
  }
  return parts.filter(Boolean).map((part) => /^[\w$]+/.exec(part)?.[0]).filter(Boolean);
}

/**
 * Checks every emit() and on() call of one source file. Returns the problems and the event
 * names emitted.
 * @param file - file name for messages
 * @param text - the file content
 * @param registry - the parsed events.json
 * @param names - the parsed EVENTS constants
 */
export function checkSource(file, text, registry, names) {
  const problems = [];
  const emitted = new Set();
  const code = blankComments(text);
  for (const match of code.matchAll(/(?<![\w$.])(emit|on)\s*\(/g)) {
    if (/function\s*$/.test(code.slice(0, match.index))) continue;
    const where = `${file}:${lineOf(code, match.index)}`;
    const { args } = callArguments(code, match.index + match[0].length - 1);
    const first = args[0] || "";
    const constant = /^EVENTS\.([A-Z0-9_]+)$/.exec(first)?.[1];
    if (/^["'`]/.test(first)) { problems.push(`${where}: ${match[1]}(${first}) uses a string, use the EVENTS constant (event-constants)`); continue; }
    if (!constant) continue;
    if (!(constant in names)) { problems.push(`${where}: EVENTS.${constant} is not defined in src/event-names.js (event-constants)`); continue; }
    if (match[1] === "emit") emitted.add(names[constant]);
    const entry = registry.find((e) => e.name === names[constant]);
    const keys = match[1] === "emit" ? objectKeys(args[1] || "") : null;
    if (entry && keys && [...keys].sort().join() !== [...(entry.payload || [])].sort().join()) problems.push(`${where}: ${entry.name} carries ${(entry.payload || []).join(", ")} but this emit passes ${keys.join(", ")} (payload-exact)`);
  }
  return { problems, emitted };
}

/**
 * Lints the whole project: the registry, the names and every file in src/.
 * @param root - the project folder
 */
export function lintProject(root) {
  const registry = JSON.parse(fs.readFileSync(path.join(root, "events.json"), "utf8"));
  const names = parseNames(fs.readFileSync(path.join(root, "src", "event-names.js"), "utf8"));
  const problems = [...registryProblems(registry), ...namesProblems(registry, names)];
  const emitted = new Set();
  const files = fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".js") && f !== "event-names.js").sort();
  for (const name of files) {
    const result = checkSource(`src/${name}`, fs.readFileSync(path.join(root, "src", name), "utf8"), registry, names);
    problems.push(...result.problems);
    result.emitted.forEach((event) => emitted.add(event));
  }
  for (const entry of registry) if (!emitted.has(entry.name)) problems.push(`events.json: ${JSON.stringify(entry.name)} is never emitted in src/ (event-emitted)`);
  return problems;
}

/**
 * Command line entry: prints the problems and exits 1 when there are any.
 */
function main() {
  const problems = lintProject(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  if (!problems.length) return console.log("lint ok");
  console.log(`${problems.join("\n")}\n${problems.length} problem(s)`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
