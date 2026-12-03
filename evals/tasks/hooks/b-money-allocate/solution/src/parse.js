// Reading a dollar text into cents.

/**
 * Parses a dollar text into integer cents without floating point math. Accepts an optional
 * leading "-", an optional "$" (after the minus sign), digits with optional thousands commas
 * (groups of exactly three digits after the first group of one to three digits), and an optional
 * decimal part of one or two digits: "$1,234.50" gives 123450, "-$3" gives -300, "1.5" gives 150,
 * ".75" gives 75. Surrounding whitespace is ignored. Anything else ("1.234", "1,23", "$", "") throws
 * an Error whose message starts with "invalid money".
 * @param {string} text - the text to read
 * @returns {number} the amount in cents
 */
export function parseMoney(text) {
  const match = /^(-)?\$?(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if (!match || (match[2] === undefined && match[3] === undefined)) throw new Error(`invalid money: ${JSON.stringify(text)}`);
  const dollars = Number((match[2] || "0").replace(/,/g, ""));
  const cents = Number((match[3] || "").padEnd(2, "0") || "0");
  const total = dollars * 100 + cents;
  return match[1] && total !== 0 ? -total : total;
}
