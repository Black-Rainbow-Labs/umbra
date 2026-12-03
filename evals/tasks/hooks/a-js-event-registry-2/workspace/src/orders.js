// In memory orders.

import { EVENTS } from "./event-names.js";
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
  emit(EVENTS.ORDER_CREATED, { id, email });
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
  emit(EVENTS.ORDER_SHIPPED, { id, email: order.email });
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
