// Sends customer mails for order events.

import { EVENTS } from "./event-names.js";
import { on } from "./events.js";

/**
 * Subscribes to the order events and sends a mail for each.
 * @param {(to: string, subject: string, body: string) => void} sendMail - delivers one mail
 * @returns {void}
 */
export function startNotifier(sendMail) {
  on(EVENTS.ORDER_CREATED, ({ id, email }) => sendMail(email, `Order ${id} received`, "Thanks for your order."));
  on(EVENTS.ORDER_SHIPPED, ({ id, email }) => sendMail(email, `Order ${id} shipped`, "Your order is on its way."));
  on(EVENTS.ORDER_CANCELLED, ({ id, email, reason }) => sendMail(email, `Order ${id} cancelled`, `Your order was cancelled: ${reason}`));
}
