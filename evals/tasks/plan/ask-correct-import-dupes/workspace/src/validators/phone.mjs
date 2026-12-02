import { normalizePhone } from "../normalize.mjs";

/**
 * Returns "invalid phone" when a phone is given but has fewer than 5 digits, otherwise null. A phone is optional.
 * @param row - a parsed row
 */
export function validatePhone(row) {
  const phone = normalizePhone(row.phone || "");
  return phone === "" || phone.replace("+", "").length >= 5 ? null : "invalid phone";
}
