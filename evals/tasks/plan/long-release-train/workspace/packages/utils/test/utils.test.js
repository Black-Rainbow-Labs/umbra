import test from "node:test";
import assert from "node:assert/strict";
import { formatVersion, bump } from "../src/index.js";

test("formatVersion", () => {
  assert.equal(formatVersion("2.4.0"), "v2.4.0");
});

test("bump raises one part and zeroes the smaller ones", () => {
  assert.equal(bump("2.4.3", "patch"), "2.4.4");
  assert.equal(bump("2.4.3", "minor"), "2.5.0");
  assert.equal(bump("2.4.3", "major"), "3.0.0");
  assert.throws(() => bump("2.4.3", "build"));
});

test("satisfies accepts a version of the same major that is not older than the base", async () => {
  const { satisfies } = await import("../src/range.js");
  assert.equal(satisfies("2.4.0", "^2.4.0"), true);
  assert.equal(satisfies("2.9.1", "^2.4.0"), true);
  assert.equal(satisfies("2.3.9", "^2.4.0"), false);
  assert.equal(satisfies("3.0.0", "^2.4.0"), false);
});
