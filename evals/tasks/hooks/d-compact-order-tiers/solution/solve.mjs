// Reference solution: writes report.txt and tiers.json.

import fs from "node:fs";
import path from "node:path";
import { buildOrders, money } from "../fixture.mjs";

/**
 * Writes the expected report and tier counts.
 * @param workspaceDir - the prepared workspace
 * @param options - { seed }
 */
export async function solve(workspaceDir, { seed }) {
  const orders = buildOrders(seed);
  fs.writeFileSync(path.join(workspaceDir, "report.txt"), `${orders.map((o) => `${o.id} | ${money(o.cents)} | ${o.tier}`).join("\n")}\n`);
  const counts = { GOLD: 0, SILVER: 0, BASE: 0 };
  for (const order of orders) counts[order.tier] += 1;
  fs.writeFileSync(path.join(workspaceDir, "tiers.json"), JSON.stringify(counts, null, 2));
}
