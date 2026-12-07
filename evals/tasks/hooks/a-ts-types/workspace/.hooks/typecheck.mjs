// Type check for the TypeScript data files of a project, written for plain node (no compiler).
// It reads the interfaces and type aliases of src/types.ts, finds every `export const name: Type = ...`
// in the other files of src/, evaluates the value and reports where it does not fit the declared
// type, in the style of the TypeScript compiler. Blocks with the errors (exit 2) and prints
// nothing when every file is fine or when the project has no src/types.ts.

import fs from "node:fs";
import path from "node:path";
import module from "node:module";
import { pathToFileURL } from "node:url";
import { readInput, block } from "./lib.mjs";

/**
 * Splits type text into tokens: string literals, numbers, names and single characters.
 * @param text - TypeScript type syntax
 */
function tokenize(text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
  return clean.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|[^\s\w]/g) || [];
}

/**
 * Parser state over a token list, with the helpers the type grammar needs.
 * @param tokens - the tokens
 */
function makeCursor(tokens) {
  let at = 0;
  return {
    peek: () => tokens[at],
    next: () => tokens[at++],
    eat(token) { if (tokens[at] === token) { at += 1; return true; } return false; },
    done: () => at >= tokens.length,
  };
}

/**
 * Parses a union of types: A | B | C.
 * @param cur - the token cursor
 */
function parseUnion(cur) {
  cur.eat("|");
  const options = [parseArrayType(cur)];
  while (cur.eat("|")) options.push(parseArrayType(cur));
  return options.length === 1 ? options[0] : { k: "union", options };
}

/**
 * Parses a base type followed by any number of [] suffixes.
 * @param cur - the token cursor
 */
function parseArrayType(cur) {
  let type = parseBase(cur);
  while (cur.peek() === "[" && cur.next() && cur.eat("]")) type = { k: "arr", of: type };
  return type;
}

/**
 * Parses an object type body after the opening brace: members separated by ; or ,.
 * @param cur - the token cursor
 */
function parseMembers(cur) {
  const props = [];
  while (!cur.eat("}")) {
    const name = cur.next().replace(/^["']|["']$/g, "");
    const optional = cur.eat("?");
    if (!cur.eat(":")) throw new Error(`expected : after ${name}`);
    props.push({ name, optional, type: parseUnion(cur) });
    if (!cur.eat(";")) cur.eat(",");
  }
  return props;
}

/**
 * Parses one base type: a literal, a keyword type, a name, Record<string, T>, a tuple, an object or ( T ).
 * @param cur - the token cursor
 */
function parseBase(cur) {
  const token = cur.next();
  if (token === undefined) throw new Error("unexpected end of type");
  if (token === "{") return { k: "obj", props: parseMembers(cur) };
  if (token === "(") { const inner = parseUnion(cur); cur.eat(")"); return inner; }
  if (token === "[") return parseTuple(cur);
  if (/^["']/.test(token)) return { k: "lit", value: token.slice(1, -1) };
  if (/^-?\d/.test(token)) return { k: "lit", value: Number(token) };
  if (token === "true" || token === "false") return { k: "lit", value: token === "true" };
  if (["string", "number", "boolean", "null", "undefined"].includes(token)) return { k: "prim", name: token };
  if (token === "Record" && cur.eat("<")) { cur.next(); cur.eat(","); const of = parseUnion(cur); cur.eat(">"); return { k: "record", of }; }
  return { k: "ref", name: token };
}

/**
 * Parses the inside of a tuple type after the opening bracket.
 * @param cur - the token cursor
 */
function parseTuple(cur) {
  const items = [];
  while (!cur.eat("]")) { items.push(parseUnion(cur)); cur.eat(","); }
  return { k: "tuple", items };
}

/**
 * Reads the type aliases and interfaces of a types file into a map from name to definition.
 * @param text - the content of src/types.ts
 */
export function parseTypeDefs(text) {
  const cur = makeCursor(tokenize(text));
  const defs = {};
  while (!cur.done()) {
    cur.eat("export");
    const word = cur.next();
    const name = cur.next();
    if (word === "type") { cur.eat("="); defs[name] = { type: parseUnion(cur) }; cur.eat(";"); continue; }
    if (word !== "interface") continue;
    const base = cur.eat("extends") ? cur.next() : null;
    cur.eat("{");
    defs[name] = { base, type: { k: "obj", props: parseMembers(cur) } };
  }
  return defs;
}

/**
 * Returns the properties of an interface including those inherited with extends.
 * @param defs - the parsed definitions
 * @param name - the interface name
 */
function interfaceProps(defs, name) {
  const def = defs[name];
  const inherited = def.base && defs[def.base] ? interfaceProps(defs, def.base) : [];
  return [...inherited, ...def.type.props];
}

/**
 * Renders a type the way the compiler names it in a message.
 * @param type - the parsed type
 */
function show(type) {
  if (type.k === "lit") return JSON.stringify(type.value);
  if (type.k === "prim") return type.name;
  if (type.k === "ref") return type.name;
  if (type.k === "arr") return `${show(type.of)}[]`;
  if (type.k === "tuple") return `[${type.items.map(show).join(", ")}]`;
  if (type.k === "union") return type.options.map(show).join(" | ");
  return type.k === "record" ? `Record<string, ${show(type.of)}>` : "{ ... }";
}

/**
 * Renders a value for a message.
 * @param value - any JSON like value
 */
function showValue(value) {
  const text = JSON.stringify(value);
  return text === undefined ? "undefined" : text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/**
 * Returns the kind of a value for matching against keyword types.
 * @param value - any value
 */
function kindOf(value) {
  if (value === null) return "null";
  return Array.isArray(value) ? "array" : typeof value;
}

/**
 * Checks a value against an object type and returns the errors: wrong, missing and unknown properties.
 * @param value - the value
 * @param props - the properties the type has
 * @param label - the type name used in messages
 * @param where - the path of the value
 * @param defs - the parsed definitions
 */
function checkProps(value, props, label, where, defs) {
  if (kindOf(value) !== "object") return [`${where}: Type ${showValue(value)} is not assignable to type '${label}'.`];
  const errors = [];
  for (const prop of props) {
    if (!(prop.name in value)) { if (!prop.optional) errors.push(`${where}: Property '${prop.name}' is missing in type but required in type '${label}'.`); continue; }
    errors.push(...checkType(value[prop.name], prop.type, `${where}.${prop.name}`, defs));
  }
  const known = new Set(props.map((prop) => prop.name));
  for (const key of Object.keys(value)) if (!known.has(key)) errors.push(`${where}: Object literal may only specify known properties, and '${key}' does not exist in type '${label}'.`);
  return errors;
}

/**
 * Checks a value against a union. Object members are told apart by their literal properties
 * (the discriminant), so the errors name the member the value was meant to be.
 * @param value - the value
 * @param type - the union type
 * @param where - the path of the value
 * @param defs - the parsed definitions
 */
function checkUnion(value, type, where, defs) {
  const options = type.options;
  const isObject = (option) => option.k === "ref" && defs[option.name]?.type.k === "obj";
  if (kindOf(value) === "object" && options.every(isObject)) {
    const fits = options.filter((option) => interfaceProps(defs, option.name).every((prop) => prop.type.k !== "lit" || prop.optional || value[prop.name] === prop.type.value));
    if (fits.length) return checkType(value, fits[0], where, defs);
    const key = interfaceProps(defs, options[0].name).find((prop) => prop.type.k === "lit")?.name;
    return [`${where}${key ? `.${key}` : ""}: Type ${showValue(key ? value[key] : value)} is not assignable to type '${options.map((o) => show(interfaceProps(defs, o.name).find((p) => p.name === key)?.type ?? o)).join(" | ")}'.`];
  }
  if (options.some((option) => checkType(value, option, where, defs).length === 0)) return [];
  return [`${where}: Type ${showValue(value)} is not assignable to type '${show(type)}'.`];
}

/**
 * Checks a value against a parsed type and returns the error lines, empty when it fits.
 * @param value - the value
 * @param type - the parsed type
 * @param where - the path of the value, used in messages
 * @param defs - the parsed definitions
 */
export function checkType(value, type, where, defs) {
  const mismatch = () => [`${where}: Type ${showValue(value)} is not assignable to type '${show(type)}'.`];
  if (type.k === "lit") return value === type.value ? [] : mismatch();
  if (type.k === "prim") return kindOf(value) === type.name || (type.name === "undefined" && value === undefined) ? [] : mismatch();
  if (type.k === "union") return checkUnion(value, type, where, defs);
  if (type.k === "arr") return Array.isArray(value) ? value.flatMap((item, i) => checkType(item, type.of, `${where}[${i}]`, defs)) : mismatch();
  if (type.k === "tuple") return Array.isArray(value) && value.length === type.items.length ? type.items.flatMap((item, i) => checkType(value[i], item, `${where}[${i}]`, defs)) : mismatch();
  if (type.k === "record") return kindOf(value) === "object" ? Object.entries(value).flatMap(([key, item]) => checkType(item, type.of, `${where}.${key}`, defs)) : mismatch();
  if (type.k === "obj") return checkProps(value, type.props, "{ ... }", where, defs);
  if (!defs[type.name]) return [`${where}: Cannot find name '${type.name}'.`];
  const def = defs[type.name];
  return def.type.k === "obj" ? checkProps(value, interfaceProps(defs, type.name), type.name, where, defs) : checkType(value, def.type, where, defs);
}

/**
 * Evaluates the exports of a TypeScript file by removing its types and its imports and importing the result.
 * @param source - the file content
 */
async function evaluateExports(source) {
  process.removeAllListeners("warning");
  const plain = module.stripTypeScriptTypes(source).replace(/^\s*import[\s\S]*?from\s*["'][^"']+["'];?/gm, "");
  return import(`data:text/javascript;base64,${Buffer.from(plain).toString("base64")}`);
}

/**
 * Checks one TypeScript file: every `export const name: Type = ...` against the parsed definitions.
 * @param file - the relative file name used in messages
 * @param source - the file content
 * @param defs - the parsed definitions
 */
export async function checkFile(file, source, defs) {
  let exported;
  try { exported = await evaluateExports(source); } catch (error) { return [`${file}: error TS1005: cannot evaluate the file: ${String(error.message).split("\n")[0]}`]; }
  const errors = [];
  for (const match of source.matchAll(/export\s+const\s+(\w+)\s*:\s*([^=]+?)\s*=/g)) {
    const [, name, typeText] = match;
    if (!(name in exported)) continue;
    errors.push(...checkType(exported[name], parseUnion(makeCursor(tokenize(typeText))), name, defs).map((line) => `${file}: error TS2322: ${line}`));
  }
  return errors;
}

/**
 * Checks every TypeScript file under src/ (except src/types.ts) against src/types.ts.
 * @param root - the workspace folder
 */
export async function checkProject(root) {
  const typesFile = path.join(root, "src", "types.ts");
  if (!fs.existsSync(typesFile)) return [];
  const defs = parseTypeDefs(fs.readFileSync(typesFile, "utf8"));
  const errors = [];
  for (const name of fs.readdirSync(path.join(root, "src")).filter((n) => n.endsWith(".ts") && n !== "types.ts").sort()) {
    errors.push(...await checkFile(`src/${name}`, fs.readFileSync(path.join(root, "src", name), "utf8"), defs));
  }
  return errors;
}

/**
 * Hook entry: runs the type check and blocks with the errors.
 */
async function main() {
  readInput();
  const errors = await checkProject(process.cwd());
  if (errors.length) block(`Type check failed (${errors.length} error${errors.length === 1 ? "" : "s"}):\n${errors.join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
