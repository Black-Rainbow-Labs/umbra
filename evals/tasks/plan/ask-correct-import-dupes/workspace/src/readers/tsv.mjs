import { splitRows } from "./csv.mjs";

/**
 * Parses tab separated text into row objects, like readCsv.
 * @param text - the text with a header line
 */
export function readTsv(text) {
  return splitRows(text, "\t");
}
