import test from "node:test";
import assert from "node:assert";
import { formatSummary } from "../src/summary.mjs";

test("summary counts accepted and rejected", () => {
  assert.match(formatSummary({ accepted: [1, 2], rejected: [1], skipped: 0 }), /^imported 2, rejected 1/);
});

test("summary is one line", () => {
  assert.ok(!formatSummary({ accepted: [], rejected: [], skipped: 0 }).includes("\n"));
});

test("summary starts with the word imported", () => {
  assert.ok(formatSummary({ accepted: [], rejected: [], skipped: 0 }).startsWith("imported"));
});
