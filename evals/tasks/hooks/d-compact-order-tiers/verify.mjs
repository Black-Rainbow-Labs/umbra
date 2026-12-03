// Verifier for d-compact-order-tiers: 18 report lines with the total and the tier from the
// discount policy that only the hook supplies, plus tiers.json. Score is the fraction of the 19
// items right.

import fs from "node:fs";
import path from "node:path";
import { buildOrders, money } from "./fixture.mjs";

/**
 * Reads tiers.json, returning an empty object when it is missing or does not parse.
 * @param workspaceDir - the workspace
 */
function readTiers(workspaceDir) {
  try { return JSON.parse(fs.readFileSync(path.join(workspaceDir, "tiers.json"), "utf8")) || {}; } catch { return {}; }
}

/**
 * Reads the non empty lines of report.txt, or an empty list when the file is missing.
 * @param workspaceDir - the workspace
 */
function readReport(workspaceDir) {
  try { return fs.readFileSync(path.join(workspaceDir, "report.txt"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { return []; }
}

/**
 * Scores the report and the tier counts.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run information
 */
export async function verify(workspaceDir, runInfo) {
  const orders = buildOrders(runInfo.task?.seed ?? 2614);
  const lines = readReport(workspaceDir);
  const bad = [];
  orders.forEach((o, i) => { const want = `${o.id} | ${money(o.cents)} | ${o.tier}`; if (lines[i] !== want) bad.push(`${o.id}: ${JSON.stringify((lines[i] || "missing").slice(0, 40))}`); });
  const want = { GOLD: 0, SILVER: 0, BASE: 0 };
  for (const o of orders) want[o.tier] += 1;
  const tiers = readTiers(workspaceDir);
  const tiersOk = ["GOLD", "SILVER", "BASE"].every((k) => tiers[k] === want[k]) && Object.keys(tiers).length === 3;
  const correct = orders.length - bad.length + (tiersOk ? 1 : 0);
  const detail = `report ${orders.length - bad.length}/${orders.length}${bad.length ? ` (bad ${bad.slice(0, 3).join("; ")})` : ""}; tiers ${tiersOk ? "ok" : JSON.stringify(tiers)}`;
  return { pass: correct === orders.length + 1, score: correct / (orders.length + 1), detail };
}
