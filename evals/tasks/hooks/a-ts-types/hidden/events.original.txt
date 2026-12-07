import type { EventDef } from "./types";

/** Every event the apps may send. */
export const events: EventDef[] = [
  { name: "search_submit", kind: "click", target: "Search", selector: "#search-go", owner: "growth", channels: ["web", "android"], sampling: 10, retention: "30d" },
  { name: "home_view", kind: "view", screen: "Home", durationMs: 1200, owner: "growth", channels: ["web", "ios", "android"], sampling: 5, retention: "30d" },
  { name: "order_complete", kind: "purchase", currency: "USD", amountCents: 12999, items: [["sku-014", 1]], coupon: null, owner: "payments", channels: ["web", "ios"], sampling: 100, retention: "forever", description: "Fires when the order is paid." },
  { name: "payment_declined", kind: "error", code: 402, fatal: false, labels: ["payment", "card"], owner: "payments", channels: ["web"], sampling: 100, retention: "1y" },
];
