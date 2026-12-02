// The cursor part of the table store.


/** Returns the token at the cursor without moving it. */
export function peekToken(cursor) {
  return cursor.tokens[cursor.pos];
}


/**
 * Takes the next token if it is the given word or operator, case insensitive for words.
 * @param cursor - parser position
 * @param value - the text to accept
 */
export function acceptToken(cursor, value) {
  const token = peekToken(cursor);
  if (token && (token.kind === "op" || token.kind === "word") && String(token.value).toLowerCase() === value) {
    cursor.pos += 1;
    return true;
  }
  return false;
}
