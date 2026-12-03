const SMALL = new Set(["a", "an", "the", "of", "in", "on", "and", "or", "to", "for"]);

/**
 * Capitalizes one lower case word: its first letter, the letter after each hyphen, and the letter
 * after the apostrophe when the word starts with a single letter and an apostrophe.
 * @param word - a lower case word
 */
function capitalizeWord(word) {
  const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return word.split("-").map((part) => (/^[a-z]'[a-z]/.test(part) ? `${part[0].toUpperCase()}'${up(part.slice(2))}` : up(part))).join("-");
}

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
  const words = text.trim().split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
  return words.map((word, i) => (i > 0 && i < words.length - 1 && SMALL.has(word) ? word : capitalizeWord(word))).join(" ");
}
