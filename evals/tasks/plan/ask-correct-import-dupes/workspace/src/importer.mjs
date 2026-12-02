import { normalizeEmail, normalizeName, normalizePhone } from "./normalize.mjs";
import { invalidReason } from "./validators/index.mjs";

/**
 * Imports contacts from parsed rows. Valid rows are accepted in input order, invalid rows are rejected with
 * their line number and reason. Returns { accepted, rejected, skipped } where skipped is a number.
 * @param rows - the parsed rows, each with a `line`
 */
export function importContacts(rows) {
  const accepted = [];
  const rejected = [];
  let skipped = 0;
  for (const row of rows) {
    const reason = invalidReason(row);
    if (reason) {
      rejected.push({ line: row.line, reason });
      continue;
    }
    accepted.push({ name: normalizeName(row.name), email: normalizeEmail(row.email), phone: normalizePhone(row.phone || "") });
  }
  return { accepted, rejected, skipped };
}
