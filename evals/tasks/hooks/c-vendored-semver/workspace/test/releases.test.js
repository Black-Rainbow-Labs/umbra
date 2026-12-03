import test from "node:test";
import assert from "node:assert/strict";
import { sortVersions, latestRelease, isUpgrade } from "../src/releases.js";
import { meetsMinimum } from "../src/checks.js";

test("plain versions sort numerically", () => {
  assert.deepEqual(sortVersions(["1.10.0", "1.2.0", "1.2.10", "1.2.9"]), ["1.2.0", "1.2.9", "1.2.10", "1.10.0"]);
});

test("latestRelease skips prereleases by default", () => {
  assert.equal(latestRelease(["1.0.0", "2.0.0-rc.1", "1.5.0"]), "1.5.0");
  assert.equal(latestRelease([]), undefined);
});

test("isUpgrade and meetsMinimum on plain versions", () => {
  assert.equal(isUpgrade("1.0.0", "1.0.1"), true);
  assert.equal(isUpgrade("1.0.1", "1.0.1"), false);
  assert.equal(meetsMinimum("2.1.0", "2.0.9"), true);
});
