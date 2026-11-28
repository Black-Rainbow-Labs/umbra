// Reply level counts from the proxy's request records (task-2766): replies by reasoning size,
// replies that ended at the output limit, and replies that reached the reasoning budget the
// request asked for.

export const REPLY_BANDS = [["0", 0, 0], ["1 to 499", 1, 499], ["500 to 1,999", 500, 1999], ["2,000 to 3,999", 2000, 3999], ["4,000 to 7,999", 4000, 7999], ["8,000 to 15,999", 8000, 15999], ["16,000 and more", 16000, Infinity]];

/**
 * Returns the chat request records of a cell, in order.
 * @param cell - { requests }
 */
export function chatRecords(cell) {
  return cell.requests.filter((r) => r.kind === "chat");
}

/**
 * Returns the reasoning tokens of one request record.
 * @param record - a chat request record
 */
export function reasoningOf(record) {
  return record.usage?.reasoning_tokens || 0;
}

/**
 * Returns true when a reply ended at the output limit: the server stopped it at `max_tokens`.
 * @param record - a chat request record
 */
export function reachedOutputLimit(record) {
  return record.finishReason === "length";
}

/**
 * Returns the reasoning budget a request sent, or null.
 * @param record - a chat request record
 */
export function budgetOf(record) {
  const budget = record.agentSampling?.reasoning_budget;
  return Number.isFinite(budget) ? budget : null;
}

/**
 * Returns true when a reply's reasoning reached the budget its request sent, so the server ended
 * the thinking itself.
 * @param record - a chat request record
 */
export function reachedBudget(record) {
  const budget = budgetOf(record);
  return budget !== null && reasoningOf(record) >= budget;
}

/**
 * Counts replies per band of reasoning tokens, with the replies that ended at the output limit in
 * a row of their own. Counts and tokens are per rep.
 * @param cells - one agent's cells
 * @param reps - the agent's rep count
 */
export function replyBands(cells, reps) {
  const records = cells.flatMap(chatRecords).filter((r) => r.usage);
  const rows = REPLY_BANDS.map(([label, from, to]) => {
    const own = records.filter((r) => !reachedOutputLimit(r) && reasoningOf(r) >= from && reasoningOf(r) <= to);
    return { label, replies: own.length / reps, reasoning: own.reduce((s, r) => s + reasoningOf(r), 0) / reps };
  });
  const cut = records.filter(reachedOutputLimit);
  rows.push({ label: "at the output limit", replies: cut.length / reps, reasoning: cut.reduce((s, r) => s + reasoningOf(r), 0) / reps });
  return rows;
}

/**
 * Counts the replies that reached the requested reasoning budget, how many of those have a tool
 * call or end the turn with text, and the cache hit rate of the request that follows each one in
 * the same phase.
 * @param cells - one agent's cells
 */
export function budgetCounts(cells) {
  let reached = 0, acted = 0, cached = 0, prompt = 0, followers = 0, sent = 0;
  for (const cell of cells) {
    const chats = chatRecords(cell);
    chats.forEach((record, index) => {
      if (budgetOf(record) !== null) sent += 1;
      if (!reachedBudget(record)) return;
      reached += 1;
      if (record.hasToolCall || record.finishReason === "stop") acted += 1;
      const next = chats[index + 1];
      if (next && next.phase === record.phase && next.usage) { followers += 1; cached += next.usage.cached_tokens; prompt += next.usage.prompt_tokens; }
    });
  }
  return { requestsWithBudget: sent, reached, acted, followers, cacheHitAfter: prompt ? cached / prompt : null };
}
