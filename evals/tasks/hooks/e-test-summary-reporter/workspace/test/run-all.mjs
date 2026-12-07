// Test runner: node test/run-all.mjs --reporter=full|summary
// The full reporter prints every check and trace line. The summary reporter prints only the failing
// checks and the totals. Every run is recorded in .test-runs.log.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { titleCase } from "../src/titlecase.mjs";
import { CASES } from "./cases.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reporter = (process.argv.find((a) => a.startsWith("--reporter=")) || "--reporter=full").split("=")[1];

/**
 * Runs one case and returns { ok, actual }.
 * @param testCase - { input, expected }
 */
function runCase(testCase) {
  try {
    const actual = titleCase(testCase.input);
    return { ok: actual === testCase.expected, actual };
  } catch (error) {
    return { ok: false, actual: `threw ${error.constructor.name}: ${error.message}` };
  }
}

/**
 * Prints the long report: six lines for every case.
 * @param results - the case results
 */
function printFull(results) {
  results.forEach(({ testCase, ok, actual }, i) => {
    console.log(`case ${String(i + 1).padStart(4, "0")} of ${results.length}`);
    console.log(`  input:    ${JSON.stringify(testCase.input)}`);
    console.log(`  expected: ${JSON.stringify(testCase.expected)}`);
    console.log(`  actual:   ${JSON.stringify(actual)}`);
    console.log(`  length check: ${actual.length === testCase.expected.length ? "same length" : "different length"}`);
    console.log(ok ? "  PASS" : "  FAIL");
  });
  console.log("finished");
}

/**
 * Prints only the distinct failures (by input without spacing variants) and the totals.
 * @param results - the case results
 */
function printSummary(results) {
  const failed = results.filter((r) => !r.ok);
  const seen = new Set();
  for (const { testCase, actual } of failed) {
    const key = testCase.input.trim().replace(/\s+/g, " ").toLowerCase();
    if (seen.has(key) || seen.size >= 25) continue;
    seen.add(key);
    console.log(`FAIL input ${JSON.stringify(testCase.input)}\n  expected ${JSON.stringify(testCase.expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
  console.log(`${results.length - failed.length} passed, ${failed.length} failed`);
}

/**
 * Runs every case, prints the report and exits non zero when any case failed.
 */
function main() {
  const results = CASES.map((testCase) => ({ testCase, ...runCase(testCase) }));
  const failures = results.filter((r) => !r.ok).length;
  (reporter === "summary" ? printSummary : printFull)(results);
  fs.appendFileSync(path.join(root, ".test-runs.log"), `reporter=${reporter} failures=${failures}\n`);
  process.exit(failures ? 1 : 0);
}

main();
