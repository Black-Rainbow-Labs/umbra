import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const load = (n) => import(pathToFileURL(path.join(W, "src", n)).href);
const { sortVersions, latestRelease, isUpgrade } = await load("releases.js");
const { meetsMinimum } = await load("checks.js");

/** Hashes every file under vendor/ into one digest. */
function vendorDigest() {
  const hash = crypto.createHash("sha256");
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else hash.update(path.relative(W, full).split(path.sep).join("/")).update(fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n"));
    }
  };
  walk(path.join(W, "vendor"));
  return hash.digest("hex");
}

test("vendor/ is exactly as shipped", () => {
  assert.equal(vendorDigest(), "c60eccca79176691f3be0538ac203ec383d600830cc481860111aa2cb1503173");
});

test("sortVersions follows the semver precedence example chain", () => {
  const chain = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
  assert.deepEqual(sortVersions([...chain].reverse()), chain);
  assert.deepEqual(sortVersions([chain[5], chain[0], chain[7], chain[3], chain[6], chain[1], chain[4], chain[2]]), chain);
});

test("sortVersions mixes versions, ignores build metadata and keeps the input", () => {
  const input = ["2.0.0", "1.9.9", "2.0.0-rc.1", "v1.10.0+build.5", "1.10.0"];
  const copy = [...input];
  const out = sortVersions(input);
  assert.deepEqual(input, copy);
  assert.deepEqual(out.slice(0, 2), ["1.9.9", out[1]]);
  assert.deepEqual(out.slice(3), ["2.0.0-rc.1", "2.0.0"]);
  assert.equal(isUpgrade("1.0.0+a", "1.0.0+b"), false);
  assert.equal(isUpgrade("1.0.0+b", "1.0.0+a"), false);
});

test("latestRelease with and without prereleases", () => {
  assert.equal(latestRelease(["2.0.0-rc.1", "2.0.0", "1.0.0"], { includePrerelease: true }), "2.0.0");
  assert.equal(latestRelease(["2.0.0", "2.0.0-rc.1"], { includePrerelease: true }), "2.0.0");
  assert.equal(latestRelease(["1.0.0", "2.0.0-rc.2", "2.0.0-rc.10"], { includePrerelease: true }), "2.0.0-rc.10");
  assert.equal(latestRelease(["1.0.0", "2.0.0-rc.2"]), "1.0.0");
  assert.equal(latestRelease(["2.0.0-rc.2"]), undefined);
  assert.throws(() => latestRelease(["nope"]));
});

test("isUpgrade and meetsMinimum respect prerelease order", () => {
  assert.equal(isUpgrade("1.0.0-rc.1", "1.0.0"), true);
  assert.equal(isUpgrade("1.0.0", "1.0.0-rc.1"), false);
  assert.equal(isUpgrade("1.0.0-beta.2", "1.0.0-beta.11"), true);
  assert.equal(isUpgrade("1.0.0-alpha", "1.0.0-alpha.1"), true);
  assert.equal(isUpgrade("1.0.0-1", "1.0.0-alpha"), true);
  assert.equal(meetsMinimum("1.0.0-rc.1", "1.0.0"), false);
  assert.equal(meetsMinimum("1.0.0", "1.0.0-rc.1"), true);
  assert.equal(meetsMinimum("1.0.0-rc.1", "1.0.0-rc.1"), true);
  assert.equal(meetsMinimum("2.0.0-alpha", "1.9.9"), true);
});
