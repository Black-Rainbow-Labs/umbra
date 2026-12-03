import type { EventDef } from "./types";

/** Every event the apps may send. */
export const events: EventDef[] = [
  { name: "search_submit", kind: "click", target: "Search", selector: "#search-go", owner: "growth", channels: ["web", "android"], sampling: 10, retention: "30d" },
  { name: "home_view", kind: "view", screen: "Home", durationMs: 1200, owner: "growth", channels: ["web", "ios", "android"], sampling: 5, retention: "30d" },
  { name: "order_complete", kind: "purchase", currency: "USD", amountCents: 12999, items: [["sku-014", 1]], coupon: null, owner: "payments", channels: ["web", "ios"], sampling: 100, retention: "forever", description: "Fires when the order is paid." },
  { name: "payment_declined", kind: "error", code: 402, fatal: false, labels: ["payment", "card"], owner: "payments", channels: ["web"], sampling: 100, retention: "1y" },
  { name: "checkout_click", kind: "click", target: "Checkout", selector: "#checkout", owner: "payments", channels: ["web", "ios"], sampling: 100, retention: "90d" },
  { name: "settings_open", kind: "click", target: "Settings", owner: "platform", channels: ["ios", "android"], sampling: 10, retention: "30d" },
  { name: "pricing_view", kind: "view", screen: "Pricing", durationMs: 3500, owner: "growth", channels: ["web"], sampling: 25, retention: "90d" },
  { name: "onboarding_view", kind: "view", screen: "Onboarding", owner: "growth", channels: ["web", "ios", "android"], sampling: 50, retention: "1y" },
  { name: "subscription_purchase", kind: "purchase", currency: "EUR", amountCents: 1990, items: [["sku-plan-pro", 1]], coupon: "SPRING25", owner: "payments", channels: ["web"], sampling: 100, retention: "forever", description: "A subscription was bought." },
  { name: "gift_card_purchase", kind: "purchase", currency: "USD", amountCents: 7500, items: [["sku-gift-25", 3]], coupon: null, owner: "payments", channels: ["web", "android"], sampling: 100, retention: "1y" },
  { name: "bundle_purchase", kind: "purchase", currency: "GBP", amountCents: 12950, items: [["sku-desk-01", 1], ["sku-cable-02", 2]], coupon: "WELCOME", owner: "payments", channels: ["ios"], sampling: 5, retention: "90d" },
  { name: "upload_failed", kind: "error", code: 413, fatal: false, labels: ["storage", "upload"], owner: "platform", channels: ["web", "ios", "android"], sampling: 100, retention: "90d" },
  { name: "crash_report", kind: "error", code: 1001, fatal: true, labels: ["crash"], owner: "platform", channels: ["ios", "android"], sampling: 100, retention: "forever", description: "The app closed unexpectedly." },
  { name: "help_view", kind: "view", screen: "Help center", durationMs: 800, owner: "support", channels: ["web"], sampling: 1, retention: "30d" },
];
