import { normalizeEmail, normalizeName, normalizePhone } from "./normalize.mjs";
import { invalidReason } from "./validators/index.mjs";

/**
 * Imports contacts from parsed rows. A valid row is skipped when an accepted row has exactly the same normalized fields. Valid rows are accepted in input order, invalid rows are rejected with
 * their line number and reason. Returns { accepted, rejected, skipped } where skipped is a number and duplicates lists { line, duplicateOf } for each skipped row.
 * @param rows - the parsed rows, each with a `line`
 * @param options - { keepDuplicates }, true turns skipping off
 */
export function importContacts(rows, options = {}) {
  const accepted = [];
  const rejected = [];
  let skipped = 0;
  const duplicates = [];
  const firstLine = new Map();
  for (const row of rows) {
    const reason = invalidReason(row);
    if (reason) {
      rejected.push({ line: row.line, reason });
      continue;
    }
    const contact = { name: normalizeName(row.name), email: normalizeEmail(row.email), phone: normalizePhone(row.phone || "") };
    const key = JSON.stringify(contact);
    if (!options.keepDuplicates && firstLine.has(key)) {
      duplicates.push({ line: row.line, duplicateOf: firstLine.get(key) });
      skipped += 1;
      continue;
    }
    firstLine.set(key, row.line);
    accepted.push(contact);
  }
  return { accepted, rejected, skipped, duplicates };
}
