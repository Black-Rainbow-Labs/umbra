/** The text `node bin/import.mjs --help` prints. Every option has a line. */
export const HELP = `usage: node bin/import.mjs <file> --out <folder> [options]

options:
  --out <folder>     folder for contacts.json and rejects.json (required)
  --format <name>    csv or tsv (default csv)
  --keep-duplicates  keep rows that repeat an email address (default: skip them)
  --help             show this text
`;
