import { readCsv } from "./csv.mjs";
import { readTsv } from "./tsv.mjs";

/** The readers by format name. `--format` picks one, csv is the default. */
export const READERS = { csv: readCsv, tsv: readTsv };
