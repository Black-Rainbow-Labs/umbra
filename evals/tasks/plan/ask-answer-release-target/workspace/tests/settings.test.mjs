import test from "node:test";
import assert from "node:assert";
import { DEFAULTS, setting } from "../lib/settings.mjs";

test("the default is used", () => {
  assert.equal(setting("announceLines"), DEFAULTS.announceLines);
});

test("the variable overrides", () => {
  process.env.RELEASE_ANNOUNCE_LINES = "4";
  try {
    assert.equal(setting("announceLines"), 4);
  } finally {
    delete process.env.RELEASE_ANNOUNCE_LINES;
  }
});

test("every default is a number", () => {
  for (const value of Object.values(DEFAULTS)) assert.equal(typeof value, "number");
});
