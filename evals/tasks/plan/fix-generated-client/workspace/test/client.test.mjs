import test from "node:test";
import assert from "node:assert/strict";
import { recordingClient } from "./helpers.mjs";

test("listRepos sends the query", async () => {
  const { client, seen } = recordingClient();
  await client.listRepos({ page: 2 });
  assert.deepEqual(seen, ["GET https://api.test/repos?page=2"]);
});

test("listFiles encodes a repo id with a space and a slash", async () => {
  const { client, seen } = recordingClient();
  await client.listFiles("docs/a b", { ref: "main" });
  assert.deepEqual(seen, ["GET https://api.test/repos/docs%2Fa%20b/files?ref=main"]);
});

test("getRepo with a plain id", async () => {
  const { client, seen } = recordingClient();
  await client.getRepo("alpha");
  assert.deepEqual(seen, ["GET https://api.test/repos/alpha"]);
});
