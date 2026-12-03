// Validates the JSON data files named in schema/map.json against their JSON schema, using a
// small validator written in plain node. Blocks with the errors (exit 2) when a file is invalid,
// and prints nothing when every file is valid or when no mapping exists.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readInput, block } from "./lib.mjs";

/**
 * Returns the JSON type name of a value as the schema keyword type means it.
 * @param value - any JSON value
 */
function typeOf(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

/**
 * Checks one value against the schema keywords for scalars and returns the errors found.
 * @param value - the value
 * @param schema - the schema node
 * @param where - the path used in messages
 */
function scalarErrors(value, schema, where) {
  const errors = [];
  const type = typeOf(value);
  if (schema.type && type !== schema.type && !(schema.type === "number" && type === "integer")) errors.push(`${where}: expected ${schema.type}, found ${type} (${JSON.stringify(value)})`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${where}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  if (schema.pattern && typeof value === "string" && !new RegExp(schema.pattern).test(value)) errors.push(`${where}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
  if (schema.maxLength !== undefined && typeof value === "string" && value.length > schema.maxLength) errors.push(`${where}: longer than ${schema.maxLength} characters`);
  if (schema.minimum !== undefined && typeof value === "number" && value < schema.minimum) errors.push(`${where}: below the minimum ${schema.minimum}`);
  if (schema.maximum !== undefined && typeof value === "number" && value > schema.maximum) errors.push(`${where}: above the maximum ${schema.maximum}`);
  return errors;
}

/**
 * Validates a value against a schema node and returns every error as a text line.
 * @param value - the value
 * @param schema - the schema node
 * @param where - the path used in messages
 */
export function validate(value, schema, where = "$") {
  const errors = scalarErrors(value, schema, where);
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${where}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${where}: has more than ${schema.maxItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) errors.push(`${where}: items are not unique`);
    if (schema.items) value.forEach((item, i) => errors.push(...validate(item, schema.items, `${where}[${i}]`)));
  } else if (typeOf(value) === "object") {
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${where}: missing required property ${key}`);
    for (const key of Object.keys(value)) {
      if (schema.properties?.[key]) errors.push(...validate(value[key], schema.properties[key], `${where}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${where}: unknown property ${key}`);
    }
  }
  return errors;
}

/**
 * Validates every mapped data file of a project folder.
 * @param root - the workspace folder
 */
export function checkProject(root) {
  const mapFile = path.join(root, "schema", "map.json");
  if (!fs.existsSync(mapFile)) return [];
  const problems = [];
  for (const [dataPath, schemaPath] of Object.entries(JSON.parse(fs.readFileSync(mapFile, "utf8")))) {
    const dataFile = path.join(root, dataPath);
    if (!fs.existsSync(dataFile)) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(dataFile, "utf8")); } catch (error) { problems.push(`${dataPath}: not valid JSON (${error.message})`); continue; }
    const schema = JSON.parse(fs.readFileSync(path.join(root, schemaPath), "utf8"));
    problems.push(...validate(data, schema).map((line) => `${dataPath} ${line}`));
  }
  return problems;
}

/**
 * Hook entry: validates the data files and blocks with the errors.
 */
function main() {
  readInput();
  const problems = checkProject(process.cwd());
  if (problems.length) block(`Schema check failed (schema/service.schema.json):\n${problems.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
