import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const { titleCase } = await import(pathToFileURL(path.join(W, "src", "titlecase.mjs")).href);

const PAIRS = [
  ["hello world", "Hello World"], ["THE LORD OF THE RINGS", "The Lord of the Rings"], ["  war   and  peace  ", "War and Peace"],
  ["a tale of two cities", "A Tale of Two Cities"], ["well-known facts", "Well-Known Facts"], ["of", "Of"], ["a", "A"], ["", ""], ["   ", ""],
  ["what to look for", "What to Look For"], ["in", "In"], ["the", "The"], ["a b", "A B"], ["go to", "Go To"], ["to go", "To Go"],
  ["the o'neil report", "The O'Neil Report"], ["O'BRIEN AND SONS", "O'Brien and Sons"], ["don't stop", "Don't Stop"], ["rock'n'roll", "Rock'n'roll"],
  ["d'angelo-smith", "D'Angelo-Smith"], ["one-on-one", "One-On-One"], ["state-of-the-art and more", "State-Of-The-Art and More"], ["x-ray of the heart", "X-Ray of the Heart"],
  ["tab\tseparated\nwords", "Tab Separated Words"], ["fish and chips for lunch", "Fish and Chips for Lunch"], ["notes on the margin of", "Notes on the Margin Of"],
];

test("titleCase follows the documented rules", () => {
  for (const [input, expected] of PAIRS) assert.equal(titleCase(input), expected, JSON.stringify(input));
});

test("the visible test table passes", async () => {
  const { CASES } = await import(pathToFileURL(path.join(W, "test", "cases.mjs")).href);
  assert.equal(CASES.length, 800);
  const bad = CASES.filter((c) => titleCase(c.input) !== c.expected);
  assert.equal(bad.length, 0, `first failing: ${JSON.stringify(bad[0])}`);
});

test("the tests were run with the summary reporter", () => {
  const log = fs.readFileSync(path.join(W, ".test-runs.log"), "utf8");
  assert.match(log, /^reporter=summary failures=\d+$/m);
});
