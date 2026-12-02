// The types part of the table store.
import { TableError, state } from "./state.mjs";


const BUILTIN_TYPES = {
  int: {
    parse: (raw) => (typeof raw === "number" ? raw : Number(String(raw).trim())),
    check: (value) => Number.isInteger(value),
    format: (value) => String(value),
  },
  float: {
    parse: (raw) => (typeof raw === "number" ? raw : Number(String(raw).trim())),
    check: (value) => typeof value === "number" && Number.isFinite(value),
    format: (value) => String(value),
  },
  text: {
    parse: (raw) => String(raw),
    check: (value) => typeof value === "string",
    format: (value) => value,
  },
  bool: {
    parse: (raw) => (typeof raw === "boolean" ? raw : ["true", "yes", "1"].includes(String(raw).toLowerCase()) ? true : ["false", "no", "0"].includes(String(raw).toLowerCase()) ? false : undefined),
    check: (value) => typeof value === "boolean",
    format: (value) => (value ? "yes" : "no"),
  },
  date: {
    parse: (raw) => (raw instanceof Date ? raw : /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? new Date(`${raw}T00:00:00Z`) : undefined),
    check: (value) => value instanceof Date && !Number.isNaN(value.getTime()),
    format: (value) => value.toISOString().slice(0, 10),
  },
  json: {
    parse: (raw) => (typeof raw === "string" ? JSON.parse(raw) : raw),
    check: (value) => value !== undefined,
    format: (value) => JSON.stringify(value),
  },
};


/**
 * Registers a column type that tables can use by name.
 * @param name - type name
 * @param definition - { parse(raw), check(value), format(value) }
 */
export function registerType(name, definition) {
  for (const key of ["parse", "check", "format"]) {
    if (typeof definition[key] !== "function") throw new TableError("BAD_TYPE", `type ${name} needs a ${key} function`);
  }
  state.types.set(name, definition);
}


/**
 * Returns the definition of a type, custom types first.
 * @param name - type name
 */
export function getType(name) {
  const type = state.types.get(name) || BUILTIN_TYPES[name];
  if (!type) throw new TableError("NO_TYPE", `unknown column type: ${name}`);
  return type;
}


/** Returns the sorted names of all types, built in and custom. */
export function typeNames() {
  return [...new Set([...Object.keys(BUILTIN_TYPES), ...state.types.keys()])].sort();
}


/**
 * Converts a raw value to the type, or throws BAD_VALUE; null and undefined stay null.
 * @param typeName - the column type
 * @param raw - the value to convert
 * @param column - the column name, used in the error message
 */
export function coerceValue(typeName, raw, column = "value") {
  if (raw === null || raw === undefined || raw === "") return null;
  const type = getType(typeName);
  let value;
  try {
    value = type.parse(raw);
  } catch (error) {
    throw new TableError("BAD_VALUE", `${column}: cannot read ${JSON.stringify(raw)} as ${typeName}`);
  }
  if (value === undefined || !type.check(value)) throw new TableError("BAD_VALUE", `${column}: cannot read ${JSON.stringify(raw)} as ${typeName}`);
  return value;
}


/**
 * Formats a stored value as text for output; null prints as an empty string.
 * @param typeName - the column type
 * @param value - the stored value
 */
export function formatValue(typeName, value) {
  if (value === null || value === undefined) return "";
  return getType(typeName).format(value);
}
