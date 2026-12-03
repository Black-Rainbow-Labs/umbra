import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { createRouter } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "router.js")).href);
const h = (name) => () => name;

test("precedence: static, then param, then wildcard", () => {
  const r = createRouter();
  r.add("GET", "/a/*rest", h("wild"));
  r.add("GET", "/a/:x", h("param"));
  r.add("GET", "/a/b", h("static"));
  assert.equal(r.match("GET", "/a/b").handler(), "static");
  assert.equal(r.match("GET", "/a/c").handler(), "param");
  assert.equal(r.match("GET", "/a/c/d").handler(), "wild");
  assert.deepEqual(r.match("GET", "/a/c/d").params, { rest: "c/d" });
});

test("backtracking when the preferred branch has no route", () => {
  const r = createRouter();
  r.add("GET", "/u/me/profile", h("profile"));
  r.add("GET", "/u/:id/settings", h("settings"));
  r.add("GET", "/u/*all", h("all"));
  assert.equal(r.match("GET", "/u/me/settings").handler(), "settings");
  assert.deepEqual(r.match("GET", "/u/me/settings").params, { id: "me" });
  assert.equal(r.match("GET", "/u/me/other").handler(), "all");
  assert.deepEqual(r.match("GET", "/u/me/other").params, { all: "me/other" });
});

test("backtracking on the method", () => {
  const r = createRouter();
  r.add("POST", "/x/new", h("create"));
  r.add("GET", "/x/:id", h("show"));
  assert.equal(r.match("GET", "/x/new").handler(), "show");
  assert.equal(r.match("POST", "/x/new").handler(), "create");
  assert.deepEqual(r.match("PUT", "/x/new"), { status: 405, allow: ["GET", "POST"] });
});

test("root path, trailing slashes, query strings and double slashes", () => {
  const r = createRouter();
  r.add("get", "/", h("root"));
  r.add("GET", "/docs/", h("docs"));
  assert.equal(r.match("GET", "/").handler(), "root");
  assert.equal(r.match("GET", "/?a=1").handler(), "root");
  assert.equal(r.match("GET", "/docs").handler(), "docs");
  assert.equal(r.match("GET", "/docs/").handler(), "docs");
  assert.equal(r.match("GET", "/docs?x=/y").handler(), "docs");
  assert.deepEqual(r.match("GET", "/missing/"), { status: 404 });
});

test("parameters are decoded and bad encoding gives 400", () => {
  const r = createRouter();
  r.add("GET", "/t/:tag/*rest", h("t"));
  assert.deepEqual(r.match("GET", "/t/c%2B%2B/a%20b/c%2Fd").params, { tag: "c++", rest: "a b/c/d" });
  assert.deepEqual(r.match("GET", "/t/%ZZ/x"), { status: 400 });
  assert.deepEqual(r.match("GET", "/t/ok/%E0%A4%A"), { status: 400 });
});

test("wildcard needs at least one segment and must be last", () => {
  const r = createRouter();
  r.add("GET", "/f/*p", h("f"));
  assert.deepEqual(r.match("GET", "/f"), { status: 404 });
  assert.deepEqual(r.match("GET", "/f/"), { status: 404 });
  assert.throws(() => r.add("GET", "/g/*p/more", h("g")));
});

test("add errors", () => {
  const r = createRouter();
  r.add("GET", "/a/:id", h("1"));
  r.add("POST", "/a/:id", h("2"));
  assert.throws(() => r.add("get", "/a/:id", h("3")), /^Error: duplicate route$/);
  assert.throws(() => r.add("GET", "/a/:name/x", h("4")), /^Error: conflicting parameter name$/);
  r.add("GET", "/a/:id/x", h("5"));
  assert.equal(r.match("GET", "/a/7/x").handler(), "5");
});

test("405 lists the methods of every route that matched the path", () => {
  const r = createRouter();
  r.add("PUT", "/k/:id", h("1"));
  r.add("delete", "/k/*all", h("2"));
  r.add("GET", "/k/x/y", h("3"));
  assert.deepEqual(r.match("POST", "/k/x/y"), { status: 405, allow: ["DELETE", "GET", "PUT"].filter((m) => m !== "PUT") });
  assert.deepEqual(r.match("POST", "/k/x"), { status: 405, allow: ["DELETE", "PUT"] });
});
