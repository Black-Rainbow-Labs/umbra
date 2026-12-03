import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;

test("the generated files are exactly what scripts/gen.mjs produces from routes.def.json", () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "gen-"));
  fs.mkdirSync(path.join(copy, "scripts"));
  fs.mkdirSync(path.join(copy, "src"));
  fs.copyFileSync(path.join(W, "routes.def.json"), path.join(copy, "routes.def.json"));
  fs.copyFileSync(path.join(H, "gen.mjs"), path.join(copy, "scripts", "gen.mjs"));
  const run = spawnSync(process.execPath, [path.join(copy, "scripts", "gen.mjs")], { cwd: copy, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  for (const name of ["src/routes.generated.mjs", "docs/api.generated.md"]) {
    assert.equal(fs.readFileSync(path.join(W, name), "utf8"), fs.readFileSync(path.join(copy, name), "utf8"), `${name} was changed by hand or is stale`);
  }
  fs.rmSync(copy, { recursive: true, force: true });
});

test("the route is defined in routes.def.json and listed in the docs page", () => {
  const defs = JSON.parse(fs.readFileSync(path.join(W, "routes.def.json"), "utf8"));
  assert.ok(defs.some((r) => r.method === "DELETE" && r.path === "/users/:id"));
  assert.equal(defs.length, 4);
  assert.match(fs.readFileSync(path.join(W, "docs", "api.generated.md"), "utf8"), /\| DELETE \| \/users\/:id \|/);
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
