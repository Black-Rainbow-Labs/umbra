// The test table: base pairs expanded with spacing and case variants (800 cases in all).

const BASE = [
  ["hello world", "Hello World"], ["the lord of the rings", "The Lord of the Rings"], ["war and peace", "War and Peace"],
  ["a tale of two cities", "A Tale of Two Cities"], ["well-known facts", "Well-Known Facts"], ["rock and roll hall of fame", "Rock and Roll Hall of Fame"],
  ["the o'neil report", "The O'Neil Report"], ["don't stop believing", "Don't Stop Believing"], ["what to look for", "What to Look For"],
  ["state-of-the-art design", "State-Of-The-Art Design"], ["a", "A"], ["of", "Of"], ["the end", "The End"], ["walk in the park", "Walk in the Park"],
  ["d'angelo and friends", "D'Angelo and Friends"], ["it's a wonderful life", "It's a Wonderful Life"], ["one-on-one talks", "One-On-One Talks"],
  ["notes on the margin of", "Notes on the Margin Of"], ["to be or not to be", "To Be or Not to Be"], ["cats", "Cats"],
  ["fish and chips for lunch", "Fish and Chips for Lunch"], ["l'amour is in the air", "L'Amour Is in the Air"], ["up-to-date in a day", "Up-To-Date in a Day"],
  ["the quick brown fox", "The Quick Brown Fox"], ["o'brien", "O'Brien"],
];
const VARIANTS = [
  (s) => s, (s) => s.toUpperCase(), (s) => `  ${s}`, (s) => `${s}  `, (s) => s.replace(/ /g, "  "), (s) => ` ${s} `,
  (s) => s.replace(/ /g, "   "), (s) => s.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
];

export const CASES = BASE.flatMap(([input, expected]) => VARIANTS.flatMap((variant) => [variant(input), variant(input).toLowerCase(), variant(input).toUpperCase(), variant(input).replace(/\b[a-z]/g, (c) => c.toUpperCase())].map((text) => ({ input: text, expected })))).slice(0, 800);
