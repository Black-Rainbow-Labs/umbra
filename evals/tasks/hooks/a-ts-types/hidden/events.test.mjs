import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import module from "node:module";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const { checkProject, checkFile, parseTypeDefs } = await import(pathToFileURL(path.join(H, "typecheck.mjs")).href);
const expected = JSON.parse(fs.readFileSync(path.join(H, "expected.json"), "utf8"));

/** Evaluates the events export of a TypeScript source text. */
async function loadEvents(source) {
  process.removeAllListeners("warning");
  const plain = module.stripTypeScriptTypes(source).replace(/^\s*import[\s\S]*?from\s*["'][^"']+["'];?/gm, "");
  return (await import(`data:text/javascript;base64,${Buffer.from(plain).toString("base64")}`)).events;
}

const events = await loadEvents(fs.readFileSync(path.join(W, "src", "events.ts"), "utf8"));
const original = await loadEvents(fs.readFileSync(path.join(H, "events.original.txt"), "utf8"));
const byName = (name) => events.find((e) => e.name === name);

test("src/types.ts is unchanged", () => {
  assert.equal(fs.readFileSync(path.join(W, "src", "types.ts"), "utf8"), fs.readFileSync(path.join(H, "types.ts"), "utf8"));
});

test("the project type checks", async () => {
  assert.deepEqual(await checkProject(W), []);
});

test("the checker rejects a wrong value, so the check above means something", async () => {
  const defs = parseTypeDefs(fs.readFileSync(path.join(H, "types.ts"), "utf8"));
  const bad = 'export const events: EventDef[] = [{ name: "x", kind: "click", target: "T", owner: "growth", channels: ["iOS"], sampling: 10, retention: "30d" }];';
  assert.equal((await checkFile("src/events.ts", bad, defs)).length, 1);
});

test("the four existing events are unchanged and the catalog has fourteen events", () => {
  assert.equal(events.length, 14);
  assert.deepEqual(events.slice(0, 4), original);
});

test("the ten new events have the right values", () => {
  for (const want of expected) {
    const got = byName(want.name);
    assert.ok(got, `${want.name} exists`);
    assert.deepEqual(got, want, want.name);
  }
});

test("the new events come after the existing ones in the order given", () => {
  assert.deepEqual(events.slice(4).map((e) => e.name), expected.map((e) => e.name));
});
