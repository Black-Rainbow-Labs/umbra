// The wheretokens part of the table store.
import { TableError } from "./state.mjs";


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
