/**
 * Trims and lowercases an email address so two spellings of one address compare equal.
 * @param email - the raw email text
 */
export function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

/**
 * Trims a person's name and collapses repeated spaces.
 * @param name - the raw name text
 */
export function normalizeName(name) {
  return String(name).trim().replace(/ +/g, " ");
}

/**
 * Keeps only the digits and a leading plus of a phone number.
 * @param phone - the raw phone text
 */
export function normalizePhone(phone) {
  const text = String(phone).trim();
  return (text.startsWith("+") ? "+" : "") + text.replace(/[^0-9]/g, "");
}
