import test from "node:test";
import assert from "node:assert/strict";
import { recordingClient } from "./helpers.mjs";
import { buildQuery } from "../src/http.mjs";
import { HttpError } from "../src/runtime/errors.mjs";

test("a 503 is retried once", async () => {
  const { client, seen } = recordingClient([503, 200]);
  await client.getRepo("alpha");
  assert.equal(seen.length, 2);
});

test("a 404 throws an HttpError", async () => {
  const { client } = recordingClient([404]);
  await assert.rejects(() => client.getRepo("alpha"), HttpError);
});

test("buildQuery leaves out undefined values", () => {
  assert.equal(buildQuery({ a: 1, b: undefined }), "?a=1");
  assert.equal(buildQuery({}), "");
});
