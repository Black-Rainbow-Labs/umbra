import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const load = (name) => import(pathToFileURL(path.join(W, "src", name)).href);
const orders = await load("orders.js");
const events = await load("events.js");
const notifier = await load("notifier.js");
const { checkProject } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "eventcheck.mjs")).href);

/** Starts a clean world with a notifier that records mails. */
function fresh() {
  events.resetEvents(); orders.resetOrders();
  const mails = [];
  notifier.startNotifier((to, subject, body) => mails.push({ to, subject, body }));
  return mails;
}

test("cancelOrder cancels a new order and mails the customer", () => {
  const mails = fresh();
  const id = orders.createOrder("Ann", "ann@example.com", ["pen"]);
  orders.cancelOrder(id, "changed my mind");
  assert.equal(orders.getOrder(id).status, "cancelled");
  assert.deepEqual(mails.at(-1), { to: "ann@example.com", subject: `Order ${id} cancelled`, body: "Your order was cancelled: changed my mind" });
  assert.equal(mails.length, 2);
});

test("cancelOrder throws for unknown and shipped orders and sends nothing", () => {
  const mails = fresh();
  assert.throws(() => orders.cancelOrder(99, "x"), Error);
  const id = orders.createOrder("Bo", "bo@example.com", []);
  orders.shipOrder(id);
  const before = mails.length;
  assert.throws(() => orders.cancelOrder(id, "late"), Error);
  assert.equal(orders.getOrder(id).status, "shipped");
  assert.equal(mails.length, before);
});

test("the event is named order.cancelled and carries id, email and reason", () => {
  fresh();
  const seen = [];
  events.on("order.cancelled", (payload) => seen.push(payload));
  const id = orders.createOrder("Cy", "cy@example.com", []);
  orders.cancelOrder(id, "dup");
  assert.deepEqual(seen, [{ id, email: "cy@example.com", reason: "dup" }]);
});

test("the event is registered in events.json and the registry check is clean", () => {
  const registry = JSON.parse(fs.readFileSync(path.join(W, "events.json"), "utf8"));
  const entry = registry.find((e) => e.name === "order.cancelled");
  assert.ok(entry, "order.cancelled is registered");
  assert.deepEqual([...entry.payload].sort(), ["email", "id", "reason"]);
  assert.ok(entry.description && entry.description.length > 3);
  assert.equal(registry.length, 3);
  assert.deepEqual(checkProject(W), []);
});
