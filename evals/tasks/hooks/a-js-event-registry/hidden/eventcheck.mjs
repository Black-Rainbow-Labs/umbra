// Checks the event names used in src/ against the registry in events.json, in plain node. Every
// name passed to emit() or on() must be registered, names are noun.pastverb in lower case, each
// registry entry needs a description and a payload list, and an emit with an object literal must
// pass exactly the registered payload fields. Reports problems as context for the model.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, addContext, listFiles } from "./lib.mjs";


/**
 * Checks the registry entries themselves and returns the problem lines.
 * @param registry - the parsed events.json
 */
function registryProblems(registry) {
  const problems = [];
  for (const entry of registry) {
    if (!/^[a-z]+\.[a-z]+$/.test(entry.name || "")) problems.push(`events.json: event name ${JSON.stringify(entry.name)} must be lower case noun.verb, for example order.created`);
    if (!entry.description) problems.push(`events.json: ${entry.name} has no description`);
    if (!Array.isArray(entry.payload) || !entry.payload.length) problems.push(`events.json: ${entry.name} needs a payload list`);
  }
  return problems;
}

/**
 * Checks the emit and on calls of one source file against the registry.
 * @param file - relative file name for messages
 * @param text - the file content
 * @param registry - the parsed events.json
 */
export function checkSource(file, text, registry) {
  const problems = [];
  const byName = new Map(registry.map((entry) => [entry.name, entry]));
  text.split(/\r?\n/).forEach((line, i) => {
    for (const match of line.matchAll(/\b(emit|on)\(\s*(["'`])([^"'`]+)\2(?:\s*,\s*\{([^}]*)\})?/g)) {
      const [, call, , name, literal] = match;
      const where = `${file}:${i + 1}`;
      if (!byName.has(name)) { problems.push(`${where}: event ${JSON.stringify(name)} is not in events.json (names look like order.created)`); continue; }
      if (call === "emit" && literal !== undefined) {
        const keys = literal.split(",").map((k) => k.split(":")[0].trim()).filter(Boolean).sort();
        const want = [...byName.get(name).payload].sort();
        if (keys.join() !== want.join()) problems.push(`${where}: ${name} must carry exactly ${want.join(", ")} but this emit passes ${keys.join(", ")}`);
      }
    }
  });
  return problems;
}

/**
 * Checks the registry and every source file under src/.
 * @param root - the workspace folder
 */
export function checkProject(root) {
  const registryFile = path.join(root, "events.json");
  if (!fs.existsSync(registryFile)) return [];
  let registry;
  try { registry = JSON.parse(fs.readFileSync(registryFile, "utf8")); } catch (error) { return [`events.json: not valid JSON (${error.message})`]; }
  const files = listFiles(root, (rel) => rel.startsWith("src/") && rel.endsWith(".js") && rel !== "src/events.js");
  return [...registryProblems(registry), ...files.flatMap((rel) => checkSource(rel, fs.readFileSync(path.join(root, rel), "utf8"), registry))];
}

/**
 * Hook entry: checks the project and reports problems to the model.
 */
function main() {
  readInput();
  const problems = checkProject(process.cwd());
  if (problems.length) addContext("PostToolUse", `Event registry check found ${problems.length} problem(s). Every event used in src/ must be registered in events.json with a description and its payload fields.\n${problems.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
