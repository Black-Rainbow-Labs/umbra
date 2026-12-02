import test from "node:test";
import assert from "node:assert";
import { COMMANDS } from "../src/commands/index.mjs";
import { HELP } from "../src/help.mjs";

test("every command has a help entry", () => {
  for (const name of Object.keys(COMMANDS)) assert.ok(HELP[name], name);
});

test("every help entry names a command", () => {
  for (const name of Object.keys(HELP)) assert.ok(COMMANDS[name], name);
});

test("every help entry has a usage line and a summary", () => {
  for (const entry of Object.values(HELP)) assert.ok(entry.usage && entry.summary);
});
