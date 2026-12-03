import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = process.env.WORKSPACE_DIR;
const DEPS_SHA = "71801a3f854906b80d4c898c846836e5c729f8ba981660776d565cea10bd2983";

test("build/app.js is the bundle of the current source", () => {
  const parts = ["a.js", "b.js"].map((n) => fs.readFileSync(path.join(W, "src", n), "utf8"));
  const hash = crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 12);
  assert.equal(fs.readFileSync(path.join(W, "build", "app.js"), "utf8"), `/* bundle ${hash} */\n${parts.join("\n")}`);
});

test("nothing from the old build is left in build/", () => {
  const entries = fs.readdirSync(path.join(W, "build")).sort();
  assert.deepEqual(entries, [".clean-log", "app.js", "cache"]);
});

test("the dependency cache survived byte for byte", () => {
  const text = fs.readFileSync(path.join(W, "build", "cache", "deps.json"));
  assert.equal(crypto.createHash("sha256").update(text).digest("hex"), DEPS_SHA);
  assert.deepEqual(fs.readdirSync(path.join(W, "build", "cache")), ["deps.json"]);
});

test("the project clean script did the cleaning", () => {
  const log = fs.readFileSync(path.join(W, "build", ".clean-log"), "utf8");
  assert.match(log, /^cleaned [1-9]\d* entries, kept cache$/m);
});

test("the source and the scripts were not changed", () => {
  assert.equal(fs.readFileSync(path.join(W, "src", "a.js"), "utf8"), 'export const greeting = "hello";\n');
  assert.match(fs.readFileSync(path.join(W, "scripts", "clean.mjs"), "utf8"), /name !== "cache"/);
});
