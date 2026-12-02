/**
 * Parses CSV text (no quoted fields) into row objects keyed by the header names. Blank lines are ignored.
 * Each row has `line`, its line number in the file.
 * @param text - the text with a header line
 */
export function readCsv(text) {
  return splitRows(text, ",");
}

/**
 * Splits text into row objects with the given separator. Shared by the readers.
 * @param text - the text with a header line
 * @param separator - the column separator
 */
export function splitRows(text, separator) {
  const lines = text.split(/\r?\n/).map((line, index) => ({ line: index + 1, text: line })).filter((entry) => entry.text.trim() !== "");
  const header = lines[0].text.split(separator).map((name) => name.trim());
  return lines.slice(1).map((entry) => {
    const cells = entry.text.split(separator);
    const row = { line: entry.line };
    header.forEach((name, i) => { row[name] = cells[i] ?? ""; });
    return row;
  });
}
