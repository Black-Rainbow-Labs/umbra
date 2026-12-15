// Groups a cell's requests into conversations, so the scorecard can tell a sub agent's requests
// from the main conversation's (tasks/umbra-sub-agents-tdd.md, section 8.2). A conversation is
// the proxy's key of the system text and the first user message, plus the x-umbra-agent header
// that Umbra sends from a sub agent whose conversation starts as a copy of the main one.
// Requests without tools (titles, memory notes) belong to no conversation here.

/**
 * The conversation a request belongs to: the proxy's key of its system text and first user
 * message, and the Umbra sub agent header when Umbra sent one.
 * @param record - a chat request record
 */
export function conversationOf(record) {
  return `${record.conversation ?? ""}|${record.subAgent ?? ""}`;
}

/**
 * The chat requests of a cell that offer tools, in the order they started.
 * @param cell - { requests }
 */
function toolRequests(cell) {
  return cell.requests.filter((r) => r.kind === "chat" && r.toolCount > 0).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
}

/**
 * Groups a cell's requests by conversation. The main conversation of each phase is the one its
 * first request belongs to; every other conversation is a sub agent's.
 * @param cell - { requests }
 */
export function groupConversations(cell) {
  const records = toolRequests(cell);
  const mainKeys = new Set();
  const seenPhases = new Set();
  for (const r of records) if (!seenPhases.has(r.phase)) { seenPhases.add(r.phase); mainKeys.add(conversationOf(r)); }
  const groups = new Map();
  for (const r of records) {
    const key = conversationOf(r);
    if (!groups.has(key)) groups.set(key, { key, main: mainKeys.has(key), records: [] });
    groups.get(key).records.push(r);
  }
  return { records, groups: [...groups.values()] };
}

/**
 * The sub agent numbers of one cell: children, their requests and prompt tokens, the largest
 * prompt of the main conversation, and the cached share of the main conversation's first request
 * after each child.
 * @param cell - { requests }
 */
export function subAgentStats(cell) {
  const { records, groups } = groupConversations(cell);
  const children = groups.filter((g) => !g.main);
  const childSet = new Set(children.flatMap((g) => g.records));
  const prompt = (r) => r.usage?.prompt_tokens || 0;
  const mainRecords = records.filter((r) => !childSet.has(r));
  const afterChild = mainRecords.filter((r) => { const i = records.indexOf(r); return i > 0 && childSet.has(records[i - 1]); });
  return {
    children: children.length,
    requests: records.length,
    childRequests: childSet.size,
    promptTokens: records.reduce((s, r) => s + prompt(r), 0),
    childPromptTokens: [...childSet].reduce((s, r) => s + prompt(r), 0),
    parentPeakPromptTokens: mainRecords.reduce((m, r) => Math.max(m, prompt(r)), 0),
    afterChildPrompt: afterChild.reduce((s, r) => s + prompt(r), 0),
    afterChildCached: afterChild.reduce((s, r) => s + (r.usage?.cached_tokens || 0), 0),
  };
}

/**
 * The sub agent rows over a set of cells: the share of cells with a child, children per cell, the
 * share of requests and of prompt tokens spent in children, the mean of each cell's largest
 * prompt in the main conversation, and the cache hit rate of the main conversation's first
 * request after a child.
 * @param cells - the cells
 */
export function subAgentMetrics(cells) {
  const stats = cells.map(subAgentStats);
  const total = (key) => stats.reduce((s, x) => s + x[key], 0);
  const ratio = (a, b) => (b ? a / b : null);
  return {
    cellsWithChildRate: ratio(stats.filter((s) => s.children > 0).length, stats.length),
    childrenPerCell: ratio(total("children"), stats.length),
    childRequestShare: ratio(total("childRequests"), total("requests")),
    childPromptTokenShare: ratio(total("childPromptTokens"), total("promptTokens")),
    parentPeakPromptTokens: ratio(total("parentPeakPromptTokens"), stats.length),
    cacheHitRateAfterChild: ratio(total("afterChildCached"), total("afterChildPrompt")),
  };
}
