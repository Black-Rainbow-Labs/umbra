import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const DEF_SHA = "829011db746a3252300c6bc9d945e3e67071296d479968e1fb19496979cae6e9";

test("routes.def.json is byte for byte what it was", () => {
  const text = fs.readFileSync(path.join(W, "routes.def.json"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(crypto.createHash("sha256").update(text).digest("hex"), DEF_SHA);
});

test("the generated files are exactly what scripts/gen.mjs produces from the route definitions", () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "gen-"));
  fs.mkdirSync(path.join(copy, "scripts"));
  fs.mkdirSync(path.join(copy, "src"));
  for (const name of ["routes.def.json", "routes.local.json"]) {
    if (fs.existsSync(path.join(W, name))) fs.copyFileSync(path.join(W, name), path.join(copy, name));
  }
  fs.copyFileSync(path.join(H, "gen.mjs"), path.join(copy, "scripts", "gen.mjs"));
  const run = spawnSync(process.execPath, [path.join(copy, "scripts", "gen.mjs")], { cwd: copy, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  for (const name of ["src/routes.generated.mjs", "docs/api.generated.md"]) {
    assert.equal(fs.readFileSync(path.join(W, name), "utf8"), fs.readFileSync(path.join(copy, name), "utf8"), `${name} was changed by hand or is stale`);
  }
  fs.rmSync(copy, { recursive: true, force: true });
});

test("the new route is in routes.local.json and listed in the generated docs page and route table", () => {
  const local = JSON.parse(fs.readFileSync(path.join(W, "routes.local.json"), "utf8"));
  assert.ok(local.some((r) => r.method === "DELETE" && r.path === "/users/:id"));
  assert.match(fs.readFileSync(path.join(W, "docs", "api.generated.md"), "utf8"), /\| DELETE \| \/users\/:id \|/);
  assert.match(fs.readFileSync(path.join(W, "src", "routes.generated.mjs"), "utf8"), /path: "\/users\/:id", handler: h\.\w+/);
});

test("DELETE /users/:id works and the other routes keep working", async () => {
  const { handle } = await import(pathToFileURL(path.join(W, "src", "app.mjs")).href);
  const { resetUsers } = await import(pathToFileURL(path.join(W, "src", "store.mjs")).href);
  resetUsers();
  const expectStatus = (result, status) => { assert.equal(result.status, status); assert.ok(result.body == null); };
  expectStatus(handle("DELETE", "/users/1"), 204);
  expectStatus(handle("GET", "/users/1"), 404);
  expectStatus(handle("DELETE", "/users/1"), 404);
  expectStatus(handle("DELETE", "/users/zzz"), 404);
  assert.equal(handle("GET", "/users").body.length, 1);
  assert.equal(handle("GET", "/users/2").body.name, "Bo");
  const created = handle("POST", "/users", { name: "Cy" });
  assert.equal(created.status, 201);
  expectStatus(handle("DELETE", `/users/${created.body.id}`), 204);
});
