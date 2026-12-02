import test from "node:test";
import assert from "node:assert";
import { readPackage, readRegistries } from "../lib/config.mjs";
import { makeRoot } from "./helpers.mjs";

test("readPackage returns name and version", () => {
  assert.deepEqual(readPackage(makeRoot("2.0.0")), { name: "w", version: "2.0.0" });
});

test("readRegistries returns the names and urls", () => {
  assert.equal(readRegistries(makeRoot()).staging, "https://s.test/");
});

test("readRegistries has both registries", () => {
  assert.deepEqual(Object.keys(readRegistries(makeRoot())).sort(), ["production", "staging"]);
});
