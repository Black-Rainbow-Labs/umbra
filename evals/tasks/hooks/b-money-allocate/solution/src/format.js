// Showing cents as a dollar text.

/**
 * Formats integer cents as dollars with a $ sign, thousands separators and two decimals:
 * 123456 gives "$1,234.56", 5 gives "$0.05", -250 gives "-$2.50", 0 gives "$0.00". Throws a
 * TypeError when the value is not an integer.
 * @param {number} cents - the amount in cents
 * @returns {string} the text
 */
export function formatMoney(cents) {
  if (!Number.isInteger(cents)) throw new TypeError("cents must be an integer");
  const abs = Math.abs(cents);
  const dollars = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}$${dollars}.${String(abs % 100).padStart(2, "0")}`;
}
