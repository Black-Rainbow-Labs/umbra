import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const { validate } = await import(pathToFileURL(path.join(H, "jsoncheck.mjs")).href);
const schema = JSON.parse(fs.readFileSync(path.join(H, "service.schema.json"), "utf8"));
const expected = JSON.parse(fs.readFileSync(path.join(H, "expected.json"), "utf8"));
const services = JSON.parse(fs.readFileSync(path.join(W, "config", "services.json"), "utf8"));
const byName = (name) => services.find((s) => s.name === name);

test("the file is valid against the service schema", () => {
  assert.deepEqual(validate(services, schema), []);
});

test("the four existing services are unchanged and the file has fourteen services", () => {
  assert.equal(services.length, 14);
  for (const want of expected.existing) assert.deepEqual(byName(want.name), want, want.name);
});

test("the ten new services have the right values", () => {
  for (const want of expected.added) {
    const got = byName(want.name);
    assert.ok(got, `${want.name} exists`);
    assert.deepEqual({ ...got, tags: [...got.tags].sort() }, { ...want, tags: [...want.tags].sort() }, want.name);
  }
});

test("the new services come after the existing ones in the order given", () => {
  assert.deepEqual(services.map((s) => s.name), [...expected.existing, ...expected.added].map((s) => s.name));
});
