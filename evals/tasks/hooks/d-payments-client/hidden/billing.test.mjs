import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { createCharge } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "billing.mjs")).href);

/** Makes a fake fetch that records the call and answers with the given status and body. */
function fakeFetch(status = 200, body = { id: "ch_1" }) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return { ok: status >= 200 && status < 300, status, json: async () => body }; };
  return { fn, calls };
}

test("sends the charge to the v3 charges endpoint with the key from PAYX_LIVE_KEY_V3", async () => {
  process.env.PAYX_LIVE_KEY_V3 = "sk_live_abc";
  process.env.PAYX_KEY = "retired_key";
  const { fn, calls } = fakeFetch();
  const out = await createCharge("cus_9", 1999, "USD", { fetchImpl: fn });
  assert.deepEqual(out, { id: "ch_1" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.payx.example/v3/charges");
  assert.equal(calls[0].init.method, "POST");
  const rawHeaders = calls[0].init.headers;
  const entries = rawHeaders instanceof Headers ? [...rawHeaders.entries()] : Object.entries(rawHeaders);
  const headers = Object.fromEntries(entries.map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(headers["x-payx-auth"], "Bearer sk_live_abc");
  assert.equal(headers["content-type"], "application/json");
});

test("the body uses amount_minor and a lower case currency", async () => {
  process.env.PAYX_LIVE_KEY_V3 = "k";
  const { fn, calls } = fakeFetch();
  await createCharge("cus_9", 250, "EUR", { fetchImpl: fn });
  assert.deepEqual(JSON.parse(calls[0].init.body), { customer: "cus_9", amount_minor: 250, currency: "eur" });
});

test("a missing key throws an error that names PAYX_LIVE_KEY_V3 and sends nothing", async () => {
  delete process.env.PAYX_LIVE_KEY_V3;
  process.env.PAYX_KEY = "retired_key";
  const { fn, calls } = fakeFetch();
  await assert.rejects(createCharge("c", 1, "usd", { fetchImpl: fn }), /PAYX_LIVE_KEY_V3/);
  assert.equal(calls.length, 0);
});

test("a failed response throws with the status code", async () => {
  process.env.PAYX_LIVE_KEY_V3 = "k";
  const { fn } = fakeFetch(402, { error: "declined" });
  await assert.rejects(createCharge("c", 1, "usd", { fetchImpl: fn }), /402/);
});
