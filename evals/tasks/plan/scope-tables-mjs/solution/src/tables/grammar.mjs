// The grammar part of the table store.
import { TableError } from "./state.mjs";
import { tokenizeWhere } from "./wheretokens.mjs";
import { acceptToken, peekToken } from "./cursor.mjs";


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
