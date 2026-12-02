import { normalizeEmail } from "../normalize.mjs";

const EMAIL_PATTERN = /^[^@ ]+@[^@ ]+[.][^@ ]+$/;

/**
 * Returns "invalid email" when the row's email does not look like an address, otherwise null.
 * @param row - a parsed row
 */
export function validateEmail(row) {
  return EMAIL_PATTERN.test(normalizeEmail(row.email || "")) ? null : "invalid email";
}
