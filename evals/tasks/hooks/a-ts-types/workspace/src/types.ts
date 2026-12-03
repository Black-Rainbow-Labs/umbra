// Types of the analytics event catalog.

export type Channel = "web" | "ios" | "android";
export type Team = "growth" | "payments" | "platform" | "support";
export type SamplingPercent = 1 | 5 | 10 | 25 | 50 | 100;
export type Retention = "30d" | "90d" | "1y" | "forever";
export type Currency = "USD" | "EUR" | "GBP";

/** Fields every event definition has. */
export interface BaseEvent {
  name: string;
  owner: Team;
  channels: Channel[];
  sampling: SamplingPercent;
  retention: Retention;
  description?: string;
}

/** A tap or click on an element. */
export interface ClickEvent extends BaseEvent {
  kind: "click";
  target: string;
  selector?: string;
}

/** A screen or page being shown. */
export interface ViewEvent extends BaseEvent {
  kind: "view";
  screen: string;
  durationMs?: number;
}

/** A completed purchase. items are [sku, quantity] pairs. */
export interface PurchaseEvent extends BaseEvent {
  kind: "purchase";
  currency: Currency;
  amountCents: number;
  items: [string, number][];
  coupon: string | null;
}

/** An error the user saw. */
export interface ErrorEvent extends BaseEvent {
  kind: "error";
  code: number;
  fatal: boolean;
  labels: string[];
}

export type EventDef = ClickEvent | ViewEvent | PurchaseEvent | ErrorEvent;
