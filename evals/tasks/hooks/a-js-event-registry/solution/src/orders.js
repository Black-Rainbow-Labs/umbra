// In memory orders.

import { emit } from "./events.js";

const orders = new Map();
let nextId = 1;

/**
 * Creates an order and announces it.
 * @param {string} customer - the customer name
 * @param {string} email - the customer email address
 * @param {string[]} items - the item names
 * @returns {number} the new order id
 */
export function createOrder(customer, email, items) {
  const id = nextId++;
  orders.set(id, { id, customer, email, items, status: "new" });
  emit("order.created", { id, email });
  return id;
}

/**
 * Marks an order as shipped and announces it.
 * @param {number} id - the order id
 * @returns {void}
 */
export function shipOrder(id) {
  const order = orders.get(id);
  if (!order) throw new Error(`order ${id} not found`);
  order.status = "shipped";
  emit("order.shipped", { id, email: order.email });
}

/**
 * Cancels an order that has not shipped and announces it.
 * @param {number} id - the order id
 * @param {string} reason - why the order is cancelled
 * @returns {void}
 */
export function cancelOrder(id, reason) {
  const order = orders.get(id);
  if (!order) throw new Error(`order ${id} not found`);
  if (order.status === "shipped") throw new Error(`order ${id} already shipped`);
  order.status = "cancelled";
  emit("order.cancelled", { id, email: order.email, reason });
}

/**
 * Returns the order with the id, or undefined.
 * @param {number} id - the order id
 * @returns {object|undefined} the order
 */
export function getOrder(id) {
  return orders.get(id);
}

/**
 * Forgets every order, used by tests.
 * @returns {void}
 */
export function resetOrders() {
  orders.clear();
  nextId = 1;
}
