// An in memory table store with typed columns, a where language, grouping, joins and text output.

// ----------------------------------------------------------------------------
// Shared state: tables, custom types, custom functions, counters and the query log
// ----------------------------------------------------------------------------

const state = {
  tables: new Map(),
  types: new Map(),
  functions: new Map(),
  stats: { queries: 0, rowsScanned: 0, indexHits: 0, inserts: 0 },
  log: [],
  maxLog: 50,
};

/** Error raised by the table store; `code` says what went wrong. */
export class TableError extends Error {
  /**
   * Builds the error.
   * @param code - short code such as NO_TABLE, BAD_VALUE or BAD_WHERE
   * @param message - human readable description
   */
  constructor(code, message) {
    super(message);
    this.name = "TableError";
    this.code = code;
  }
}

/** Removes every table, custom type, custom function and log entry, and zeroes the counters. */
export function resetState() {
  state.tables.clear();
  state.types.clear();
  state.functions.clear();
  state.log.length = 0;
  for (const key of Object.keys(state.stats)) state.stats[key] = 0;
}

/** Returns a copy of the counters. */
export function getStats() {
  return { ...state.stats };
}

/** Returns a copy of the most recent query log entries, oldest first. */
export function getQueryLog() {
  return state.log.map((entry) => ({ ...entry }));
}

/** Returns one { name, rows, indexes } entry per table, in creation order. */
export function tableSummary() {
  return [...state.tables.keys()].map((name) => ({ name, rows: rowCount(name), indexes: [...getTable(name).indexes.keys()] }));
}

/**
 * Adds a query to the log and counts it; the log keeps only the most recent entries.
 * @param table - table name
 * @param where - the where text, or an empty string
 * @param rows - number of rows returned
 */
function recordQuery(table, where, rows) {
  state.stats.queries += 1;
  state.log.push({ seq: state.stats.queries, table, where, rows });
  while (state.log.length > state.maxLog) state.log.shift();
}

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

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

// ----------------------------------------------------------------------------
// Tables, rows and indexes
// ----------------------------------------------------------------------------

/**
 * Creates a table from column definitions.
 * @param name - table name
 * @param columns - list of { name, type, required, unique, default }
 */
export function createTable(name, columns) {
  if (state.tables.has(name)) throw new TableError("TABLE_EXISTS", `table ${name} already exists`);
  if (!Array.isArray(columns) || columns.length === 0) throw new TableError("BAD_SCHEMA", `table ${name} needs columns`);
  const seen = new Set();
  for (const column of columns) {
    if (seen.has(column.name)) throw new TableError("BAD_SCHEMA", `duplicate column ${column.name}`);
    seen.add(column.name);
    getType(column.type);
  }
  const table = { name, columns: columns.map((c) => ({ required: false, unique: false, default: null, ...c })), rows: [], indexes: new Map(), nextId: 1 };
  state.tables.set(name, table);
  return table;
}

/**
 * Returns a table or throws NO_TABLE.
 * @param name - table name
 */
export function getTable(name) {
  const table = state.tables.get(name);
  if (!table) throw new TableError("NO_TABLE", `no table named ${name}`);
  return table;
}

/** Returns the table names in creation order. */
export function tableNames() {
  return [...state.tables.keys()];
}

/**
 * Removes a table.
 * @param name - table name
 */
export function dropTable(name) {
  getTable(name);
  state.tables.delete(name);
}

/** Returns how many rows a table has. */
export function rowCount(name) {
  return getTable(name).rows.length;
}

/**
 * Builds a stored row from raw input: defaults, coercion, required and unique checks.
 * @param table - the table
 * @param raw - an object of raw column values
 */
function buildRow(table, raw) {
  const row = { id: table.nextId };
  for (const column of table.columns) {
    const given = raw[column.name];
    const value = coerceValue(column.type, given === undefined ? column.default : given, column.name);
    if (value === null && column.required) throw new TableError("MISSING_VALUE", `${column.name} is required`);
    if (value !== null && column.unique && table.rows.some((r) => sameValue(r[column.name], value))) throw new TableError("DUPLICATE", `${column.name} must be unique: ${formatValue(column.type, value)}`);
    row[column.name] = value;
  }
  const unknown = Object.keys(raw).filter((key) => !table.columns.some((c) => c.name === key));
  if (unknown.length) throw new TableError("UNKNOWN_COLUMN", `unknown column ${unknown[0]}`);
  return row;
}

/**
 * Compares two stored values for equality, dates by time.
 * @param a - first value
 * @param b - second value
 */
function sameValue(a, b) {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === "object" && a !== null) return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/**
 * Adds one row to a table and returns the stored row.
 * @param tableName - table name
 * @param raw - an object of raw column values
 */
export function insertRow(tableName, raw) {
  const table = getTable(tableName);
  const row = buildRow(table, raw);
  table.nextId += 1;
  table.rows.push(row);
  for (const [column, index] of table.indexes) addToIndex(index, row, column);
  state.stats.inserts += 1;
  return row;
}

/**
 * Adds several rows; if one is rejected none of them is added.
 * @param tableName - table name
 * @param rawRows - list of raw row objects
 */
export function insertMany(tableName, rawRows) {
  const table = getTable(tableName);
  const savedRows = table.rows.length;
  const savedId = table.nextId;
  try {
    return rawRows.map((raw) => insertRow(tableName, raw));
  } catch (error) {
    table.rows.length = savedRows;
    table.nextId = savedId;
    rebuildIndexes(table);
    throw error;
  }
}

/**
 * Updates the rows that match a where text and returns how many changed.
 * @param tableName - table name
 * @param whereText - where expression, or an empty string for every row
 * @param changes - an object of raw column values to set
 */
export function updateRows(tableName, whereText, changes) {
  const table = getTable(tableName);
  const matched = matchingRows(table, whereText);
  for (const row of matched) {
    for (const [key, raw] of Object.entries(changes)) {
      const column = table.columns.find((c) => c.name === key);
      if (!column) throw new TableError("UNKNOWN_COLUMN", `unknown column ${key}`);
      row[key] = coerceValue(column.type, raw, key);
    }
  }
  rebuildIndexes(table);
  return matched.length;
}

/**
 * Deletes the rows that match a where text and returns how many were removed.
 * @param tableName - table name
 * @param whereText - where expression, or an empty string for every row
 */
export function deleteRows(tableName, whereText) {
  const table = getTable(tableName);
  const doomed = new Set(matchingRows(table, whereText));
  table.rows = table.rows.filter((row) => !doomed.has(row));
  rebuildIndexes(table);
  return doomed.size;
}

/**
 * Adds a row to an index of one column.
 * @param index - Map of value key to list of rows
 * @param row - the row
 * @param column - the indexed column
 */
function addToIndex(index, row, column) {
  const key = indexKey(row[column]);
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(row);
}

/** Turns a stored value into the text key an index uses. */
function indexKey(value) {
  return value instanceof Date ? `d:${value.getTime()}` : `${typeof value}:${JSON.stringify(value)}`;
}

/**
 * Rebuilds every index of a table from its rows.
 * @param table - the table
 */
function rebuildIndexes(table) {
  for (const column of table.indexes.keys()) {
    const index = new Map();
    for (const row of table.rows) addToIndex(index, row, column);
    table.indexes.set(column, index);
  }
}

/**
 * Creates an index on a column so equality lookups do not scan the table.
 * @param tableName - table name
 * @param column - column name
 */
export function createIndex(tableName, column) {
  const table = getTable(tableName);
  if (!table.columns.some((c) => c.name === column)) throw new TableError("UNKNOWN_COLUMN", `unknown column ${column}`);
  table.indexes.set(column, new Map());
  rebuildIndexes(table);
}

// ----------------------------------------------------------------------------
// The where language: tokens, parser, functions and evaluator
// ----------------------------------------------------------------------------

const WHERE_TOKEN = /\s*(?:(\d+(?:\.\d+)?)|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|!=|==|[-+*\/%<>=(),]))/y;

/**
 * Splits a where text into tokens of { kind, value }.
 * @param text - the where text
 */
export function tokenizeWhere(text) {
  const tokens = [];
  WHERE_TOKEN.lastIndex = 0;
  const source = text.trimEnd();
  while (WHERE_TOKEN.lastIndex < source.length) {
    const start = WHERE_TOKEN.lastIndex;
    const match = WHERE_TOKEN.exec(source);
    if (!match) throw new TableError("BAD_WHERE", `cannot read where near: ${source.slice(start, start + 8)}`);
    if (match[1] !== undefined) tokens.push({ kind: "num", value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ kind: "str", value: match[2].replace(/\\(.)/g, "$1") });
    else if (match[3] !== undefined) tokens.push({ kind: "str", value: match[3].replace(/\\(.)/g, "$1") });
    else if (match[4] !== undefined) tokens.push({ kind: "word", value: match[4] });
    else tokens.push({ kind: "op", value: match[5] });
  }
  return tokens;
}

/**
 * Parses a where text into a tree of plain objects.
 * @param text - the where text
 */
export function parseWhere(text) {
  const tokens = tokenizeWhere(text);
  const cursor = { tokens, pos: 0 };
  const tree = parseOr(cursor);
  if (cursor.pos < tokens.length) throw new TableError("BAD_WHERE", `unexpected ${tokens[cursor.pos].value}`);
  return tree;
}

/**
 * Says how a where text would run on a table: `scan`, or `index on <column>` for a plain equality on an indexed column.
 * @param tableName - table name
 * @param whereText - where expression
 */
export function explainWhere(tableName, whereText) {
  const table = getTable(tableName);
  const tree = parseWhere(whereText);
  if (tree.op === "==" && tree.left.op === "col" && tree.right.op === "lit" && table.indexes.has(tree.left.name)) return `index on ${tree.left.name}`;
  return "scan";
}

/** Returns the token at the cursor without moving it. */
function peekToken(cursor) {
  return cursor.tokens[cursor.pos];
}

/**
 * Takes the next token if it is the given word or operator, case insensitive for words.
 * @param cursor - parser position
 * @param value - the text to accept
 */
function acceptToken(cursor, value) {
  const token = peekToken(cursor);
  if (token && (token.kind === "op" || token.kind === "word") && String(token.value).toLowerCase() === value) {
    cursor.pos += 1;
    return true;
  }
  return false;
}

/** Parses `a or b`. */
function parseOr(cursor) {
  let node = parseAnd(cursor);
  while (acceptToken(cursor, "or")) node = { op: "or", left: node, right: parseAnd(cursor) };
  return node;
}

/** Parses `a and b`. */
function parseAnd(cursor) {
  let node = parseNot(cursor);
  while (acceptToken(cursor, "and")) node = { op: "and", left: node, right: parseNot(cursor) };
  return node;
}

/** Parses `not a`. */
function parseNot(cursor) {
  if (acceptToken(cursor, "not")) return { op: "not", operand: parseNot(cursor) };
  return parseComparison(cursor);
}

/** Parses comparisons, `like`, `in (...)` and `is [not] null`. */
function parseComparison(cursor) {
  const left = parseSum(cursor);
  const token = peekToken(cursor);
  if (!token) return left;
  if (token.kind === "op" && ["=", "==", "!=", "<", ">", "<=", ">="].includes(token.value)) {
    cursor.pos += 1;
    return { op: token.value === "=" ? "==" : token.value, left, right: parseSum(cursor) };
  }
  if (acceptToken(cursor, "like")) return { op: "like", left, right: parseSum(cursor) };
  if (acceptToken(cursor, "in")) return { op: "in", left, list: parseList(cursor) };
  if (acceptToken(cursor, "is")) {
    const negate = acceptToken(cursor, "not");
    if (!acceptToken(cursor, "null")) throw new TableError("BAD_WHERE", "expected null after is");
    return negate ? { op: "not", operand: { op: "isnull", operand: left } } : { op: "isnull", operand: left };
  }
  return left;
}

/** Parses a parenthesized, comma separated list of expressions. */
function parseList(cursor) {
  if (!acceptToken(cursor, "(")) throw new TableError("BAD_WHERE", "expected ( after in");
  const items = [];
  while (!acceptToken(cursor, ")")) {
    items.push(parseSum(cursor));
    acceptToken(cursor, ",");
    if (!peekToken(cursor)) throw new TableError("BAD_WHERE", "missing )");
  }
  return items;
}

/** Parses `a + b` and `a - b`. */
function parseSum(cursor) {
  let node = parseProduct(cursor);
  for (;;) {
    const token = peekToken(cursor);
    if (!token || token.kind !== "op" || !["+", "-"].includes(token.value)) return node;
    cursor.pos += 1;
    node = { op: token.value, left: node, right: parseProduct(cursor) };
  }
}

/** Parses `a * b`, `a / b` and `a % b`. */
function parseProduct(cursor) {
  let node = parseAtom(cursor);
  for (;;) {
    const token = peekToken(cursor);
    if (!token || token.kind !== "op" || !["*", "/", "%"].includes(token.value)) return node;
    cursor.pos += 1;
    node = { op: token.value, left: node, right: parseAtom(cursor) };
  }
}

/** Parses a number, string, column, function call or parenthesized expression. */
function parseAtom(cursor) {
  const token = cursor.tokens[cursor.pos++];
  if (!token) throw new TableError("BAD_WHERE", "unexpected end of where");
  if (token.kind === "num" || token.kind === "str") return { op: "lit", value: token.value };
  if (token.kind === "op" && token.value === "(") {
    const inner = parseOr(cursor);
    if (!acceptToken(cursor, ")")) throw new TableError("BAD_WHERE", "missing )");
    return inner;
  }
  if (token.kind === "op" && token.value === "-") return { op: "neg", operand: parseAtom(cursor) };
  if (token.kind === "word") {
    const lower = token.value.toLowerCase();
    if (lower === "true" || lower === "false") return { op: "lit", value: lower === "true" };
    if (lower === "null") return { op: "lit", value: null };
    if (acceptToken(cursor, "(")) return { op: "call", name: lower, args: parseCallArgs(cursor) };
    return { op: "col", name: token.value };
  }
  throw new TableError("BAD_WHERE", `unexpected ${token.value}`);
}

/** Parses function call arguments up to the closing parenthesis. */
function parseCallArgs(cursor) {
  const args = [];
  while (!acceptToken(cursor, ")")) {
    args.push(parseOr(cursor));
    acceptToken(cursor, ",");
    if (!peekToken(cursor)) throw new TableError("BAD_WHERE", "missing ) in call");
  }
  return args;
}

const FUNCTIONS = {
  upper: (v) => (v === null ? null : String(v).toUpperCase()),
  lower: (v) => (v === null ? null : String(v).toLowerCase()),
  len: (v) => (v === null ? 0 : String(v).length),
  abs: (v) => (v === null ? null : Math.abs(v)),
  round: (v, digits = 0) => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits),
  contains: (text, part) => text !== null && String(text).includes(String(part)),
  startswith: (text, part) => text !== null && String(text).startsWith(String(part)),
  endswith: (text, part) => text !== null && String(text).endsWith(String(part)),
  coalesce: (...values) => values.find((v) => v !== null && v !== undefined) ?? null,
  year: (d) => (d instanceof Date ? d.getUTCFullYear() : null),
  month: (d) => (d instanceof Date ? d.getUTCMonth() + 1 : null),
  day: (d) => (d instanceof Date ? d.getUTCDate() : null),
};

/**
 * Registers a function the where language can call.
 * @param name - function name, lowercase
 * @param fn - function of the evaluated arguments; the row is available as `this.row`
 */
export function registerFunction(name, fn) {
  state.functions.set(name.toLowerCase(), fn);
}

/**
 * Looks a function up, custom functions first.
 * @param name - function name
 */
function lookupFunction(name) {
  const fn = state.functions.get(name) || FUNCTIONS[name];
  if (!fn) throw new TableError("BAD_WHERE", `unknown function ${name}`);
  return fn;
}

/**
 * Converts a SQL like pattern with % and _ to a regular expression.
 * @param pattern - the like pattern
 */
function likeToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, "is");
}

/**
 * Compares two values for the where language; null never compares true except with is null.
 * @param op - the operator
 * @param a - left value
 * @param b - right value
 */
function compareValues(op, a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  const x = a instanceof Date ? a.getTime() : a;
  const y = b instanceof Date ? b.getTime() : b;
  switch (op) {
    case "==": return x === y;
    case "!=": return x !== y;
    case "<": return x < y;
    case ">": return x > y;
    case "<=": return x <= y;
    default: return x >= y;
  }
}

/**
 * Evaluates a parsed where tree against one row.
 * @param node - a tree from parseWhere
 * @param row - a stored row
 */
export function evalWhere(node, row) {
  switch (node.op) {
    case "lit": return node.value;
    case "col": return row[node.name] === undefined ? null : row[node.name];
    case "and": return Boolean(evalWhere(node.left, row)) && Boolean(evalWhere(node.right, row));
    case "or": return Boolean(evalWhere(node.left, row)) || Boolean(evalWhere(node.right, row));
    case "not": return !evalWhere(node.operand, row);
    case "neg": return -evalWhere(node.operand, row);
    case "isnull": return evalWhere(node.operand, row) === null;
    case "like": return likeToRegExp(evalWhere(node.right, row)).test(String(evalWhere(node.left, row)));
    case "in": return node.list.some((item) => compareValues("==", evalWhere(node.left, row), evalWhere(item, row)));
    case "call": return lookupFunction(node.name).apply({ row }, node.args.map((arg) => evalWhere(arg, row)));
    case "+": return evalWhere(node.left, row) + evalWhere(node.right, row);
    case "-": return evalWhere(node.left, row) - evalWhere(node.right, row);
    case "*": return evalWhere(node.left, row) * evalWhere(node.right, row);
    case "/": return evalWhere(node.left, row) / evalWhere(node.right, row);
    case "%": return evalWhere(node.left, row) % evalWhere(node.right, row);
    default: return compareValues(node.op, evalWhere(node.left, row), evalWhere(node.right, row));
  }
}

// ----------------------------------------------------------------------------
// Queries: filtering, sorting, paging, grouping and joins
// ----------------------------------------------------------------------------

/**
 * Returns the rows of a table that match a where text; a plain equality on an indexed column uses the index.
 * @param table - the table
 * @param whereText - where expression, or an empty string for every row
 */
function matchingRows(table, whereText) {
  if (!whereText || !whereText.trim()) {
    state.stats.rowsScanned += table.rows.length;
    return [...table.rows];
  }
  const tree = parseWhere(whereText);
  if (tree.op === "==" && tree.left.op === "col" && tree.right.op === "lit" && table.indexes.has(tree.left.name)) {
    state.stats.indexHits += 1;
    const found = table.indexes.get(tree.left.name).get(indexKey(tree.right.value)) || [];
    state.stats.rowsScanned += found.length;
    return [...found];
  }
  state.stats.rowsScanned += table.rows.length;
  return table.rows.filter((row) => Boolean(evalWhere(tree, row)));
}

/**
 * Compares two values for sorting; null sorts last, dates by time, text by code point.
 * @param a - first value
 * @param b - second value
 */
function compareForSort(a, b) {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
  if (b === null || b === undefined) return -1;
  const x = a instanceof Date ? a.getTime() : a;
  const y = b instanceof Date ? b.getTime() : b;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Sorts rows by a list of keys such as `["name", "-age"]`; a leading minus sorts descending.
 * @param rows - the rows
 * @param keys - list of column names
 */
export function sortRows(rows, keys) {
  const specs = keys.map((key) => (key.startsWith("-") ? { column: key.slice(1), sign: -1 } : { column: key, sign: 1 }));
  return [...rows].sort((a, b) => {
    for (const { column, sign } of specs) {
      const c = compareForSort(a[column], b[column]);
      if (c !== 0) return (a[column] == null || b[column] == null ? 1 : sign) * c;
    }
    return a.id - b.id;
  });
}

/**
 * Runs a query on one table and returns the matching rows as copies.
 * @param tableName - table name
 * @param options - { where, columns, orderBy, limit, offset, distinct }
 */
export function selectRows(tableName, options = {}) {
  const table = getTable(tableName);
  let rows = matchingRows(table, options.where || "");
  if (options.orderBy && options.orderBy.length) rows = sortRows(rows, options.orderBy);
  const columns = options.columns && options.columns.length ? options.columns : ["id", ...table.columns.map((c) => c.name)];
  for (const column of columns) if (column !== "id" && !table.columns.some((c) => c.name === column)) throw new TableError("UNKNOWN_COLUMN", `unknown column ${column}`);
  let result = rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]])));
  if (options.distinct) result = uniqueRows(result);
  const offset = options.offset || 0;
  result = result.slice(offset, options.limit === undefined ? undefined : offset + options.limit);
  recordQuery(tableName, options.where || "", result.length);
  return result;
}

/**
 * Removes repeated rows, keeping the first of each.
 * @param rows - list of plain row objects
 */
function uniqueRows(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Counts rows of a table that match a where text; this is the function behind the where language's count_where.
 * @param tableName - table name
 * @param whereText - where expression
 */
export function countWhere(tableName, whereText = "") {
  return matchingRows(getTable(tableName), whereText).length;
}

FUNCTIONS.count_where = (tableName, whereText) => countWhere(tableName, whereText);

const AGGREGATES = {
  count: (values) => values.length,
  sum: (values) => values.reduce((a, b) => a + b, 0),
  avg: (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null),
  min: (values) => (values.length ? values.reduce((a, b) => (compareForSort(a, b) <= 0 ? a : b)) : null),
  max: (values) => (values.length ? values.reduce((a, b) => (compareForSort(a, b) >= 0 ? a : b)) : null),
  first: (values) => (values.length ? values[0] : null),
  last: (values) => (values.length ? values[values.length - 1] : null),
  median: (values) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  },
  variance: (values) => {
    if (!values.length) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  },
  distinct: (values) => new Set(values.map((v) => JSON.stringify(v))).size,
};

/**
 * Returns the names of the aggregate functions.
 */
export function aggregateNames() {
  return Object.keys(AGGREGATES);
}

/**
 * Groups rows and computes aggregates, for example `{ total: ["sum", "amount"] }` grouped by `city`.
 * @param rows - list of row objects
 * @param groupBy - list of column names to group by, empty for one group
 * @param specs - object of output name to [aggregate, column]
 */
export function aggregateRows(rows, groupBy, specs) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify(groupBy.map((column) => row[column]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  if (groups.size === 0 && groupBy.length === 0) groups.set("[]", []);
  const result = [];
  for (const members of groups.values()) {
    const out = {};
    for (const column of groupBy) out[column] = members[0][column];
    for (const [name, [fn, column]] of Object.entries(specs)) {
      if (!AGGREGATES[fn]) throw new TableError("BAD_AGGREGATE", `unknown aggregate ${fn}`);
      const values = members.map((m) => m[column]).filter((v) => v !== null && v !== undefined);
      out[name] = AGGREGATES[fn](fn === "count" && column === "*" ? members : values);
    }
    result.push(out);
  }
  return result;
}

/**
 * Joins two tables on equal columns and returns rows whose keys are `table.column`.
 * @param leftName - left table name
 * @param rightName - right table name
 * @param on - [leftColumn, rightColumn]
 * @param kind - "inner" or "left"
 */
export function joinTables(leftName, rightName, on, kind = "inner") {
  const left = getTable(leftName);
  const right = getTable(rightName);
  const lookup = new Map();
  for (const row of right.rows) {
    const key = indexKey(row[on[1]]);
    if (!lookup.has(key)) lookup.set(key, []);
    lookup.get(key).push(row);
  }
  const result = [];
  for (const l of left.rows) {
    const matches = l[on[0]] === null ? [] : lookup.get(indexKey(l[on[0]])) || [];
    if (matches.length === 0 && kind === "left") matches.push(null);
    for (const r of matches) {
      const out = {};
      for (const c of ["id", ...left.columns.map((c) => c.name)]) out[`${leftName}.${c}`] = l[c];
      for (const c of ["id", ...right.columns.map((c) => c.name)]) out[`${rightName}.${c}`] = r ? r[c] : null;
      result.push(out);
    }
  }
  state.stats.rowsScanned += left.rows.length + right.rows.length;
  recordQuery(`${leftName}+${rightName}`, "", result.length);
  return result;
}

// ----------------------------------------------------------------------------
// Output
// ----------------------------------------------------------------------------

/**
 * Turns one cell into text; dates print as YYYY-MM-DD, null as an empty string.
 * @param value - a cell value
 */
function cellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/**
 * Renders rows as an aligned text table with a header and a rule.
 * @param rows - list of row objects with the same keys
 */
export function formatTable(rows) {
  if (rows.length === 0) return "(no rows)";
  const headers = Object.keys(rows[0]);
  const body = rows.map((row) => headers.map((h) => cellText(row[h])));
  const widths = headers.map((h, i) => Math.max(h.length, ...body.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join(" | ").trimEnd();
  return [line(headers), widths.map((w) => "-".repeat(w)).join("-+-"), ...body.map(line)].join("\n");
}

/**
 * Quotes a CSV field when it holds a comma, quote or line break.
 * @param text - the field text
 */
function csvField(text) {
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Renders rows as CSV with a header line and `\n` line endings.
 * @param rows - list of row objects with the same keys
 */
export function toCsv(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  return [headers.map(csvField).join(","), ...rows.map((row) => headers.map((h) => csvField(cellText(row[h]))).join(","))].join("\n") + "\n";
}

/**
 * Renders rows as a JSON array, one row per line.
 * @param rows - list of row objects
 */
export function toJson(rows) {
  if (rows.length === 0) return "[]";
  return "[\n" + rows.map((row) => "  " + JSON.stringify(row, function (key, value) { return this[key] instanceof Date ? this[key].toISOString().slice(0, 10) : value; })).join(",\n") + "\n]";
}

/**
 * Renders rows as a Markdown table.
 * @param rows - list of row objects with the same keys
 */
export function toMarkdown(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const escape = (text) => text.replace(/\|/g, "\\|");
  return [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${headers.map((h) => escape(cellText(row[h]))).join(" | ")} |`)].join("\n");
}

/**
 * Describes a table's columns as text, one line per column.
 * @param tableName - table name
 */
export function describeTable(tableName) {
  const table = getTable(tableName);
  const lines = [`${table.name} (${table.rows.length} rows)`];
  for (const c of table.columns) {
    const flags = [c.required ? "required" : "", c.unique ? "unique" : "", table.indexes.has(c.name) ? "indexed" : ""].filter(Boolean);
    lines.push(`  ${c.name}: ${c.type}${flags.length ? ` (${flags.join(", ")})` : ""}`);
  }
  return lines.join("\n");
}
