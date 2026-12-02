import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { DEFAULTS } from "../src/config.mjs";

const docs = fs.readFileSync(new URL("../docs/SETTINGS.md", import.meta.url), "utf8");

test("every setting has a row with its variable and default", () => {
  for (const [name, value] of Object.entries(DEFAULTS)) {
    const variable = `NOTES_${name.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
    assert.match(docs, new RegExp(`^\| ${name} \| ${variable} \| ${value} \|`, "m"), name);
  }
});

test("every default is a number", () => {
  for (const value of Object.values(DEFAULTS)) assert.equal(typeof value, "number");
});

test("the table has a header row", () => {
  assert.match(docs, /^\| setting \| variable \| default \|/m);
});
