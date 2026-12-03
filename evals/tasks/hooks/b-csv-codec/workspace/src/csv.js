// A small CSV codec (RFC 4180 style, comma separated).

/**
 * Parses CSV text into an array of rows, each an array of strings. A field may be wrapped in
 * double quotes, and then it can contain commas, line breaks and doubled quotes ("" is one
 * quote). Records end with \n or \r\n; a final line break does not create an extra empty record.
 * Empty text gives []. A blank line in the middle is a record with one empty field. A quote in
 * the middle of an unquoted field is kept as it is. Throws an Error with the message
 * "unterminated quote" when a quoted field never closes, and an Error with the message
 * "unexpected character after closing quote" when a closing quote is followed by anything other
 * than a comma, a line break or the end of the text.
 * @param {string} text - the CSV text
 * @returns {string[][]} the rows
 */
export function parseCsv(text) {
  throw new Error("not implemented");
}

/**
 * Parses CSV text whose first record is a header into an array of objects keyed by the header
 * names. A row with fewer fields than the header gets "" for the missing ones. A row with more
 * fields than the header throws an Error whose message is "row N has too many fields" where N is
 * the 1 based number of the data row. Text with only a header, or no text, gives [].
 * @param {string} text - the CSV text
 * @returns {Array<Object<string, string>>} the objects
 */
export function parseCsvObjects(text) {
  throw new Error("not implemented");
}

/**
 * Writes rows as CSV text. Each record ends with \n, including the last one, and no rows gives
 * "". A field is wrapped in double quotes, with inner quotes doubled, when it contains a comma, a
 * double quote, \n or \r. Other fields are written as they are. Values that are not strings are
 * converted with String(), and null and undefined become an empty field. A row with no fields is
 * written as an empty line (just a line break).
 * @param {Array<Array<unknown>>} rows - the rows to write
 * @returns {string} the CSV text
 */
export function toCsv(rows) {
  throw new Error("not implemented");
}
