import { validateEmail } from "./email.mjs";
import { validateName } from "./name.mjs";
import { validatePhone } from "./phone.mjs";

/** The checks every row goes through, in order. The first reason found is reported. */
export const VALIDATORS = [validateName, validateEmail, validatePhone];

/**
 * Returns the reason a row is invalid, or null when every validator accepts it.
 * @param row - a parsed row
 */
export function invalidReason(row) {
  for (const validator of VALIDATORS) {
    const reason = validator(row);
    if (reason) return reason;
  }
  return null;
}
