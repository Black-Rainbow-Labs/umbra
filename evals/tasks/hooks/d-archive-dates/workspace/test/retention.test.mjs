import test from "node:test";
import assert from "node:assert/strict";
import { isKept } from "../src/retention.mjs";

test("backups are kept for 30 days", () => {
  const now = new Date("2026-12-02T00:00:00Z");
  assert.equal(isKept(new Date("2026-11-02T00:00:00Z"), now), true);
  assert.equal(isKept(new Date("2026-11-01T23:59:59Z"), now), false);
});
