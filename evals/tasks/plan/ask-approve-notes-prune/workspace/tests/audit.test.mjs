import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ACTIONS, record } from "../src/audit.mjs";

const docs = fs.readFileSync(new URL("../docs/AUDIT.md", import.meta.url), "utf8");

test("every action has a row in docs/AUDIT.md", () => {
  for (const action of ACTIONS) assert.match(docs, new RegExp(`^\| ${action} \|`, "m"), action);
});

test("record refuses an unknown action", () => {
  assert.throws(() => record({ home: os.tmpdir() }, "explode", "a"), /unknown audit action/);
});

test("record appends a line", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  record({ home }, "remove", "a");
  assert.equal(fs.readFileSync(path.join(home, "audit.log"), "utf8"), "remove a\n");
});
