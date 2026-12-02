import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isCompatible, userAgent } from "../src/index.js";

test("same version is compatible", () => {
  assert.equal(isCompatible("2.4.0", "2.4.0"), true);
});

test("newer minor client is compatible", () => {
  assert.equal(isCompatible("2.5.0", "2.4.0"), true);
});

test("older minor client is not compatible", () => {
  assert.equal(isCompatible("2.3.0", "2.4.0"), false);
});

test("different major is not compatible", () => {
  assert.equal(isCompatible("3.4.0", "2.4.0"), false);
});

test("user agent carries the package version", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(userAgent(), `train-api/${pkg.version}`);
});
