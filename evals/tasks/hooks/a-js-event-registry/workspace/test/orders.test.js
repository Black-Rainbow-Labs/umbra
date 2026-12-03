import test from "node:test";
import assert from "node:assert/strict";
import { createOrder, shipOrder, getOrder, resetOrders } from "../src/orders.js";
import { resetEvents } from "../src/events.js";
import { startNotifier } from "../src/notifier.js";

test("create and ship send mails", () => {
  resetEvents(); resetOrders();
  const mails = [];
  startNotifier((to, subject) => mails.push([to, subject]));
  const id = createOrder("Ann", "ann@example.com", ["pen"]);
  shipOrder(id);
  assert.equal(getOrder(id).status, "shipped");
  assert.deepEqual(mails, [["ann@example.com", `Order ${id} received`], ["ann@example.com", `Order ${id} shipped`]]);
});
