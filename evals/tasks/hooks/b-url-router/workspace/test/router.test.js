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

test("precedence is static, then parameter, then wildcard", () => {
  const r = createRouter();
  r.add("GET", "/p/*rest", h("wild"));
  r.add("GET", "/p/:x", h("param"));
  r.add("GET", "/p/fixed", h("static"));
  assert.equal(r.match("GET", "/p/fixed").handler(), "static");
  assert.equal(r.match("GET", "/p/other").handler(), "param");
  assert.equal(r.match("GET", "/p/other/more/deep").handler(), "wild");
  assert.deepEqual(r.match("GET", "/p/other/more/deep").params, { rest: "other/more/deep" });
});

test("a failed branch falls back to the next choice", () => {
  const r = createRouter();
  r.add("GET", "/v/self/inbox", h("inbox"));
  r.add("GET", "/v/:id/prefs", h("prefs"));
  r.add("GET", "/v/*any", h("any"));
  assert.equal(r.match("GET", "/v/self/prefs").handler(), "prefs");
  assert.deepEqual(r.match("GET", "/v/self/prefs").params, { id: "self" });
  assert.equal(r.match("GET", "/v/self/zzz").handler(), "any");
  assert.deepEqual(r.match("GET", "/v/self/zzz").params, { any: "self/zzz" });
  assert.equal(r.match("GET", "/v/self/inbox").handler(), "inbox");
});

test("a route for another method does not block the right one", () => {
  const r = createRouter();
  r.add("PUT", "/w/fresh", h("put"));
  r.add("GET", "/w/:id", h("show"));
  assert.equal(r.match("GET", "/w/fresh").handler(), "show");
  assert.equal(r.match("PUT", "/w/fresh").handler(), "put");
  assert.deepEqual(r.match("DELETE", "/w/fresh"), { status: 405, allow: ["GET", "PUT"] });
});

test("root path, trailing slashes and query strings", () => {
  const r = createRouter();
  r.add("get", "/", h("root"));
  r.add("GET", "/guide/", h("guide"));
  r.add("GET", "/list", h("list"));
  assert.equal(r.match("GET", "/").handler(), "root");
  assert.equal(r.match("GET", "/?q=z").handler(), "root");
  assert.equal(r.match("GET", "/guide").handler(), "guide");
  assert.equal(r.match("GET", "/guide/").handler(), "guide");
  assert.equal(r.match("GET", "/guide/?a=/b").handler(), "guide");
  assert.equal(r.match("GET", "/list/").handler(), "list");
  assert.equal(r.match("GET", "/list?x=/y/z").handler(), "list");
  assert.deepEqual(r.match("GET", "/nothing/"), { status: 404 });
  assert.deepEqual(r.match("GET", "/nothing?x=1"), { status: 404 });
});

test("captured values are decoded and bad encoding gives 400", () => {
  const r = createRouter();
  r.add("GET", "/g/:name/*tail", h("g"));
  assert.deepEqual(r.match("GET", "/g/a%26b/x%20y/z%2Fw").params, { name: "a&b", tail: "x y/z/w" });
  assert.deepEqual(r.match("GET", "/g/%GG/x"), { status: 400 });
  assert.deepEqual(r.match("GET", "/g/fine/%E0%A4%A"), { status: 400 });
});

test("a wildcard needs at least one segment", () => {
  const r = createRouter();
  r.add("GET", "/m/*rest", h("m"));
  assert.deepEqual(r.match("GET", "/m"), { status: 404 });
  assert.deepEqual(r.match("GET", "/m/"), { status: 404 });
  assert.deepEqual(r.match("GET", "/m/x").params, { rest: "x" });
});

test("add errors", () => {
  const r = createRouter();
  r.add("GET", "/b/:key", h("1"));
  r.add("POST", "/b/:key", h("2"));
  assert.throws(() => r.add("get", "/b/:key", h("3")), /^Error: duplicate route$/);
  assert.throws(() => r.add("GET", "/b/:other/x", h("4")), /^Error: conflicting parameter name$/);
  r.add("GET", "/b/:key/x", h("5"));
  assert.equal(r.match("GET", "/b/9/x").handler(), "5");
});

test("405 lists the sorted methods of every route that matched the path", () => {
  const r = createRouter();
  r.add("PUT", "/n/:id", h("1"));
  r.add("delete", "/n/*all", h("2"));
  r.add("GET", "/n/a/b", h("3"));
  assert.deepEqual(r.match("POST", "/n/a/b"), { status: 405, allow: ["DELETE", "GET"] });
  assert.deepEqual(r.match("POST", "/n/a"), { status: 405, allow: ["DELETE", "PUT"] });
});
