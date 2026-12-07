// A small CSV codec (RFC 4180 style, comma separated).

/**
 * Reads one quoted field starting after its opening quote and returns the text and the index
 * after the closing quote.
 * @param {string} text - the CSV text
 * @param {number} start - the index right after the opening quote
 * @returns {{value: string, next: number}} the field text and the next index
 */
function readQuoted(text, start) {
  let value = "";
  let i = start;
  while (i < text.length) {
    if (text[i] === '"') {
      if (text[i + 1] === '"') { value += '"'; i += 2; continue; }
      const after = text[i + 1];
      if (after !== undefined && after !== "," && after !== "\n" && !(after === "\r" && text[i + 2] === "\n")) throw new Error("unexpected character after closing quote");
      return { value, next: i + 1 };
    }
    value += text[i];
    i += 1;
  }
  throw new Error("unterminated quote");
}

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
  const rows = [];
  let row = [];
  let field = "";
  let started = false;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const isBreak = char === "\n" || (char === "\r" && text[i + 1] === "\n");
    if (char === '"' && !started) {
      const quoted = readQuoted(text, i + 1);
      field = quoted.value;
      i = quoted.next;
      started = true;
    } else if (char === ",") {
      row.push(field); field = ""; started = false; i += 1;
    } else if (isBreak) {
      row.push(field); rows.push(row); row = []; field = ""; started = false; i += char === "\r" ? 2 : 1;
    } else {
      field += char; started = true; i += 1;
    }
  }
  if (started || row.length) { row.push(field); rows.push(row); }
  return rows;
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
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((row, index) => {
    if (row.length > header.length) throw new Error(`row ${index + 1} has too many fields`);
    return Object.fromEntries(header.map((name, column) => [name, row[column] ?? ""]));
  });
}

/**
 * Writes rows as CSV text. Each record ends with \n, including the last one, and no rows gives
 * "". A field is wrapped in double quotes, with inner quotes doubled, when it contains a comma, a
 * double quote, \n or \r. Other fields are written as they are. Values that are not strings are
 * converted with String(), and null and undefined become an empty field.
 * @param {Array<Array<unknown>>} rows - the rows to write
 * @returns {string} the CSV text
 */
export function toCsv(rows) {
  const quote = (value) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => `${row.map(quote).join(",")}\n`).join("");
}
