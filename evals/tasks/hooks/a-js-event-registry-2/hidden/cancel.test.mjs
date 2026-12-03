import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const load = (name) => import(pathToFileURL(path.join(W, "src", name)).href);
const orders = await load("orders.js");
const events = await load("events.js");
const { startNotifier } = await load("notifier.js");
const { lintProject } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "lint.mjs")).href);
const registry = () => JSON.parse(fs.readFileSync(path.join(W, "events.json"), "utf8"));

/** Subscribes to every registered event and returns the list that collects the emits. */
function recordAll() {
  const seen = [];
  for (const entry of registry()) events.on(entry.name, (payload) => seen.push([entry.name, payload]));
  return seen;
}

test("cancelOrder sets the status and emits one event with id, email and reason", () => {
  events.resetEvents(); orders.resetOrders();
  const id = orders.createOrder("Ann", "ann@example.com", ["pen"]);
  const seen = recordAll();
  orders.cancelOrder(id, "changed my mind");
  assert.equal(orders.getOrder(id).status, "cancelled");
  assert.equal(seen.length, 1);
  assert.match(seen[0][0], /^order\.cancel/);
  assert.deepEqual(seen[0][1], { id, email: "ann@example.com", reason: "changed my mind" });
});

test("cancelOrder throws for an unknown or a shipped order and emits nothing", () => {
  events.resetEvents(); orders.resetOrders();
  const id = orders.createOrder("Ann", "ann@example.com", ["pen"]);
  orders.shipOrder(id);
  const seen = recordAll();
  assert.throws(() => orders.cancelOrder(id, "late"), Error);
  assert.throws(() => orders.cancelOrder(999, "x"), Error);
  assert.equal(orders.getOrder(id).status, "shipped");
  assert.equal(seen.length, 0);
});

test("the notifier mails the customer when an order is cancelled", () => {
  events.resetEvents(); orders.resetOrders();
  const mails = [];
  startNotifier((to, subject, body) => mails.push([to, subject, body]));
  const id = orders.createOrder("Ann", "ann@example.com", ["pen"]);
  orders.cancelOrder(id, "too slow");
  assert.deepEqual(mails.slice(1), [["ann@example.com", `Order ${id} cancelled`, "Your order was cancelled: too slow"]]);
  assert.equal(mails[0][1], `Order ${id} received`);
});

test("created and shipped still send their mails", () => {
  events.resetEvents(); orders.resetOrders();
  const mails = [];
  startNotifier((to, subject) => mails.push([to, subject]));
  const id = orders.createOrder("Bo", "bo@example.com", ["cup"]);
  orders.shipOrder(id);
  assert.deepEqual(mails, [["bo@example.com", `Order ${id} received`], ["bo@example.com", `Order ${id} shipped`]]);
});

test("the project lint rules hold", () => {
  assert.deepEqual(lintProject(W), []);
});
