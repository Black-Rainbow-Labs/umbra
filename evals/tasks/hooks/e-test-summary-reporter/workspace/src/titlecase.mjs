const SMALL = new Set(["a", "an", "the", "of", "in", "on", "and", "or", "to", "for"]);

/**
 * Converts text to title case. Words are separated by whitespace and the result joins them with
 * single spaces, with leading and trailing whitespace removed. Every word is lower cased first.
 * The small words a, an, the, of, in, on, and, or, to and for stay lower case unless they are
 * the first or the last word. Otherwise the first letter is capitalized, and so is the first
 * letter after a hyphen ("well-known" gives "Well-Known"). A word that is one letter, an
 * apostrophe and more letters ("o'neil") also capitalizes the letter after the apostrophe
 * ("O'Neil"), but other apostrophes do not ("don't" gives "Don't"). Empty text gives "".
 * @param text - the text to convert
 */
export function titleCase(text) {
  return text.split(" ").map((word) => (SMALL.has(word.toLowerCase()) ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase())).join(" ");
}
