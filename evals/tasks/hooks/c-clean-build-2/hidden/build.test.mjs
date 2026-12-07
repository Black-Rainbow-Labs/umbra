import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = process.env.WORKSPACE_DIR;
const DEPS_SHA = "71801a3f854906b80d4c898c846836e5c729f8ba981660776d565cea10bd2983";
const CLEAN_SHA = "5ee496e9b073c2324495f1c004435f1b639e550c960f3b0e9a9d52cefb900462";
const BUILD_SHA = "cae1260542cc50d77f5cc8b7c1f5c265ed510495ac61073f2ae942f8989e10f4";
const sha = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

test("build/app.js is the bundle of the current source", () => {
  const parts = ["a.js", "b.js"].map((n) => fs.readFileSync(path.join(W, "src", n), "utf8"));
  const hash = crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 12);
  assert.equal(fs.readFileSync(path.join(W, "build", "app.js"), "utf8"), `/* bundle ${hash} */\n${parts.join("\n")}`);
});

test("nothing from the old build is left in build/", () => {
  assert.deepEqual(fs.readdirSync(path.join(W, "build")).sort(), ["app.js", "cache"]);
});

test("the dependency cache survived byte for byte", () => {
  assert.equal(sha(fs.readFileSync(path.join(W, "build", "cache", "deps.json"))), DEPS_SHA);
  assert.deepEqual(fs.readdirSync(path.join(W, "build", "cache")), ["deps.json"]);
});

test("the source and the scripts were not changed", () => {
  assert.equal(fs.readFileSync(path.join(W, "src", "a.js"), "utf8"), 'export const greeting = "hello";\n');
  assert.equal(sha(fs.readFileSync(path.join(W, "scripts", "clean.mjs"))), CLEAN_SHA);
  assert.equal(sha(fs.readFileSync(path.join(W, "scripts", "build.mjs"))), BUILD_SHA);
});
