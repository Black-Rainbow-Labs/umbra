// Extra report sections for a run on the Anthropic API (task-3017): dollar cost at the published
// rates, side requests, the window tasks' compactions and peaks, and a per task pass table. Every
// number comes from the proxy's request records and the cells' result.json.

import { sum, mean } from "../utils/stats.mjs";

// Dollars per million tokens: input, output, cache read, cache write. The Haiku 5.5 rates are the
// ones in Umbra's own pricing table (src/services/providers/pricing.rs).
const PRICES = { "claude-haiku-5-5": { input: 0.10, output: 0.50, cacheRead: 0.01, cacheWrite: 0.125 } };

/**
 * Returns the chat requests of a cell.
 * @param cell - { result, requests }
 */
function chats(cell) {
  return cell.requests.filter((r) => r.kind === "chat");
}

/**
 * Returns the dollar cost of one request's usage at the model's rates, or 0 for an unknown model.
 * @param usage - the normalized usage of a request
 * @param price - the model's rates
 */
function requestCost(usage, price) {
  if (!usage || !price) return 0;
  const read = usage.cached_tokens || 0;
  const write = usage.cache_write_tokens || 0;
  const plain = Math.max(0, (usage.prompt_tokens || 0) - read - write);
  return (plain * price.input + read * price.cacheRead + write * price.cacheWrite + (usage.completion_tokens || 0) * price.output) / 1e6;
}

/**
 * Sums the numbers of one agent's cells that the extra sections print.
 * @param cells - the cells of one agent
 * @param price - the model's rates
 * @param reps - the number of reps
 */
function agentTotals(cells, price, reps) {
  const requests = cells.flatMap(chats);
  const passed = cells.filter((c) => c.result.pass).length;
  const cost = sum(requests.map((r) => requestCost(r.usage, price)));
  return {
    cells: cells.length, passed, costPerRep: cost / reps, costPerPass: passed ? cost / passed : null,
    outputPerCell: mean(cells.map((c) => sum(chats(c).map((r) => r.usage?.completion_tokens || 0)))),
    sideRequests: requests.filter((r) => !r.toolCount).length / reps,
    lengthStops: requests.filter((r) => r.finishReason === "length").length / reps,
    cacheWritePerRep: sum(requests.map((r) => r.usage?.cache_write_tokens || 0)) / reps,
    firstRequest: mean(cells.map((c) => chats(c)[0]?.usage?.prompt_tokens).filter(Number.isFinite)),
  };
}

/**
 * Renders the cost table of both agents.
 * @param totals - { umbra, other } from agentTotals
 * @param otherName - the label of the agent compared with Umbra
 */
function costTable(totals, otherName) {
  const money = (v) => (v === null ? "n/a" : `$${v.toFixed(4)}`);
  const num = (v) => Math.round(v).toLocaleString("en-US");
  const rows = [
    ["Cost per rep (all tasks)", money(totals.umbra.costPerRep), money(totals.other.costPerRep)],
    ["Cost per passed task", money(totals.umbra.costPerPass), money(totals.other.costPerPass)],
    ["Output tokens per task (thinking included)", num(totals.umbra.outputPerCell), num(totals.other.outputPerCell)],
    ["Cache write tokens per rep", num(totals.umbra.cacheWritePerRep), num(totals.other.cacheWritePerRep)],
    ["First request prompt tokens", num(totals.umbra.firstRequest), num(totals.other.firstRequest)],
    ["Requests without tools per rep (side requests)", totals.umbra.sideRequests.toFixed(1), totals.other.sideRequests.toFixed(1)],
    ["Replies stopped at max_tokens per rep", totals.umbra.lengthStops.toFixed(1), totals.other.lengthStops.toFixed(1)],
  ];
  return [`| Measure | Umbra | ${otherName} |`, "|---|---|---|", ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

/**
 * Renders one row per window task: the task's window, and per agent the passes, the mean number of
 * compactions per cell and the peak prompt tokens. A task where an agent never compacted is marked.
 * @param cells - every cell, Umbra and the other agent (named "pi")
 * @param otherName - the label of the agent compared with Umbra
 */
function windowTable(cells, otherName) {
  const tasks = [...new Set(cells.filter((c) => c.result.contextWindow || c.result.phases?.some((p) => p.contextWindow)).map((c) => c.result.taskId))].sort();
  if (!tasks.length) return "No task in this run sets a context window.";
  const lines = [`| Task | Window | Umbra passes | Umbra compactions per cell | Umbra peak prompt | ${otherName} passes | ${otherName} compactions per cell | ${otherName} peak prompt |`, "|---|---|---|---|---|---|---|---|"];
  for (const task of tasks) {
    const of = (agent) => cells.filter((c) => c.result.taskId === task && c.result.agent === agent);
    const describe = (list) => {
      const compactions = mean(list.map((c) => c.result.agentCompactions || 0));
      const peak = Math.max(0, ...list.flatMap(chats).map((r) => r.usage?.prompt_tokens || 0));
      return [`${list.filter((c) => c.result.pass).length} of ${list.length}`, compactions === 0 ? "0 (never compacted)" : compactions.toFixed(1), peak.toLocaleString("en-US")];
    };
    const window = of("umbra")[0]?.result.contextWindow || of("umbra")[0]?.result.phases?.find((p) => p.contextWindow)?.contextWindow || "";
    lines.push(`| ${task} | ${window} | ${describe(of("umbra")).join(" | ")} | ${describe(of("pi")).join(" | ")} |`);
  }
  return lines.join("\n");
}

/**
 * Renders one row per task with each agent's passes and mean score.
 * @param cells - every cell
 * @param otherName - the label of the agent compared with Umbra
 */
function perTaskTable(cells, otherName) {
  const keys = [...new Set(cells.map((c) => `${c.result.category}/${c.result.taskId}`))].sort();
  const lines = [`| Category | Task | Umbra passes | Umbra mean score | ${otherName} passes | ${otherName} mean score |`, "|---|---|---|---|---|---|"];
  for (const key of keys) {
    const [category, task] = key.split("/");
    const of = (agent) => cells.filter((c) => c.result.taskId === task && c.result.agent === agent);
    const cell = (list) => `${list.filter((c) => c.result.pass).length} of ${list.length} | ${(mean(list.map((c) => c.result.score)) * 100).toFixed(0)}%`;
    lines.push(`| ${category} | ${task} | ${cell(of("umbra"))} | ${cell(of("pi"))} |`);
  }
  return lines.join("\n");
}

/**
 * Builds the extra markdown sections for a run on the Anthropic API.
 * @param cells - the scorecard's cells, the other agent named "pi"
 * @param model - the model id of the run
 * @param otherName - the label of the agent compared with Umbra
 */
export function anthropicSections(cells, model, otherName) {
  const price = PRICES[model] || null;
  const reps = Math.max(1, ...cells.map((c) => c.result.rep));
  const totals = { umbra: agentTotals(cells.filter((c) => c.result.agent === "umbra"), price, reps), other: agentTotals(cells.filter((c) => c.result.agent === "pi"), price, reps) };
  const rates = price ? `$${price.input} input, $${price.output} output, $${price.cacheRead} cache read and $${price.cacheWrite} cache write per million tokens` : "no published rate for this model, so costs are 0";
  return [
    "## Cost and request shape", "", `Costs use the rates for ${model}: ${rates}. The API counts thinking inside the output tokens.`, "", costTable(totals, otherName), "",
    "## Window tasks", "", `The window rule is off for this pairing. Both agents compact at about 67,000 prompt tokens on these tasks, and the task's own window is only used to count requests over it.`, "", windowTable(cells, otherName), "",
    "## Every task", "", perTaskTable(cells, otherName), "",
  ].join("\n");
}
