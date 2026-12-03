// Reading a dollar text into cents.

/**
 * Parses a dollar text into integer cents without floating point math. Accepts an optional
 * leading "-", an optional "$" (after the minus sign), digits with optional thousands commas
 * (groups of exactly three digits after the first group of one to three digits), and an optional
 * decimal part of one or two digits. "-0" and "-0.00" give 0, never -0: "$1,234.50" gives 123450, "-$3" gives -300, "1.5" gives 150,
 * ".75" gives 75. Surrounding whitespace is ignored. Anything else ("1.234", "1,23", "$", "") throws
 * an Error whose message starts with "invalid money".
 * @param {string} text - the text to read
 * @returns {number} the amount in cents
 */
export function parseMoney(text) {
  throw new Error("not implemented");
}
