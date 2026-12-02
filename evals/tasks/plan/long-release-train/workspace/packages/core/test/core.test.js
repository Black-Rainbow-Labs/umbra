import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { VERSION, parse, compare } from "../src/index.js";

test("VERSION matches the package version", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, pkg.version);
});

test("parse and compare", () => {
  assert.deepEqual(parse("1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.ok(compare("1.10.0", "1.9.9") > 0);
  assert.throws(() => parse("1.2"));
});
