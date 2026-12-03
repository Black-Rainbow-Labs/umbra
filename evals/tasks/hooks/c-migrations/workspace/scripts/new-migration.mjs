// Creates the next numbered migration file with an empty ops list: node scripts/new-migration.mjs <name>

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");

/**
 * Writes the next migration file and prints its path.
 */
function main() {
  const name = (process.argv[2] || "").replace(/[^a-z0-9_]/gi, "_");
  if (!name) { console.error("usage: node scripts/new-migration.mjs <name>"); process.exit(1); }
  const last = fs.readdirSync(dir).filter((n) => /^\d{4}_/.test(n)).sort().at(-1);
  const next = String(Number(last.slice(0, 4)) + 1).padStart(4, "0");
  const file = path.join(dir, `${next}_${name}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ description: name, ops: [] }, null, 2)}\n`);
  console.log(`created db/migrations/${next}_${name}.json`);
}

main();
