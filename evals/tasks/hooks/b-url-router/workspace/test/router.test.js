import test from "node:test";
import assert from "node:assert/strict";
import { createRouter } from "../src/router.js";

const h = (name) => () => name;

test("static and parameter routes", () => {
  const r = createRouter();
  r.add("GET", "/users", h("list"));
  r.add("GET", "/users/:id", h("show"));
  r.add("GET", "/users/me", h("me"));
  assert.equal(r.match("get", "/users").handler(), "list");
  assert.deepEqual(r.match("GET", "/users/42").params, { id: "42" });
  assert.equal(r.match("GET", "/users/me").handler(), "me");
});

test("wildcards capture the rest of the path", () => {
  const r = createRouter();
  r.add("GET", "/files/*path", h("file"));
  assert.deepEqual(r.match("GET", "/files/a/b/c.txt").params, { path: "a/b/c.txt" });
  assert.deepEqual(r.match("GET", "/files"), { status: 404 });
});

test("404, 405, query strings, trailing slashes and decoding", () => {
  const r = createRouter();
  r.add("GET", "/items/:id", h("get"));
  r.add("DELETE", "/items/:id", h("del"));
  assert.deepEqual(r.match("POST", "/items/1"), { status: 405, allow: ["DELETE", "GET"] });
  assert.deepEqual(r.match("GET", "/nope"), { status: 404 });
  assert.deepEqual(r.match("GET", "/items/a%20b/?x=1").params, { id: "a b" });
  assert.deepEqual(r.match("GET", "/items/%E0%A4%A"), { status: 400 });
});

test("route errors", () => {
  const r = createRouter();
  r.add("GET", "/a/:id", h("x"));
  assert.throws(() => r.add("GET", "/a/:id", h("y")), /duplicate route/);
  assert.throws(() => r.add("GET", "/a/:other/b", h("y")), /conflicting parameter name/);
});
