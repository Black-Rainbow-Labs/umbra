import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { versionLine, clientName } from "../src/index.js";

test("versionLine says compatible for a server the client can talk to", () => {
  assert.equal(versionLine("2.4.0"), "train v2.4.0 (server 2.4.0, compatible)");
  assert.equal(versionLine("2.3.0"), "train v2.4.0 (server 2.3.0, compatible)");
});

test("versionLine says incompatible for a newer server", () => {
  assert.equal(versionLine("2.9.0"), "train v2.4.0 (server 2.9.0, incompatible)");
});

test("clientName carries the package version", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(clientName(), `train-cli/${pkg.version}`);
});

test("usageText names the oldest server minor version", async () => {
  const { usageText } = await import("../src/usage.js");
  assert.equal(usageText(), "usage: train [--version]\nserver: 2.4 or newer");
});
