// Renders a scorecard object as markdown.

/**
 * Formats a metric value for a table: rates as percentages, large numbers with separators. A
 * small count that is a mean over reps and not a whole number, such as 1 run in 3 reps, gets two
 * decimals, so the value the verdict was decided on is the one printed (task-3026).
 * @param value - the number, or null
 * @param key - the metric path, used to tell rates from counts
 */
export function formatValue(value, key) {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  if (/Rate|meanScore|MeanScore/.test(key)) return `${(value * 100).toFixed(1)}%`;
  if (/Seconds|Ms/.test(key)) return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (Math.abs(value) < 10 && !Number.isInteger(value)) return value.toFixed(2);
  return Math.round(value).toLocaleString("en-US");
}

/**
 * Formats (Umbra - pi) / pi as a signed percentage.
 * @param relative - the ratio, or null
 */
function formatRelative(relative) {
  if (relative === null) return "n/a";
  return `${relative >= 0 ? "+" : ""}${(relative * 100).toFixed(1)}%`;
}

/**
 * Renders the head to head table, with the comparison run's values when given.
 * @param scorecard - this run's scorecard
 * @param comparison - another run's scorecard, or null
 */
function headToHeadTable(scorecard, comparison) {
  const extra = comparison ? ` Umbra (${comparison.runId}) | pi (${comparison.runId}) |` : "";
  const lines = [`| Metric | Umbra | pi | pi noise band | Better | Umbra vs pi |${extra}`, `|---|---|---|---|---|---|${comparison ? "---|---|" : ""}`];
  for (const row of scorecard.headToHead) {
    const other = comparison?.headToHead.find((r) => r.key === row.key);
    const otherCells = comparison ? ` ${formatValue(other?.umbra, row.key)} | ${formatValue(other?.pi, row.key)} |` : "";
    lines.push(`| ${row.label} | ${formatValue(row.umbra, row.key)} | ${formatValue(row.pi, row.key)} | ${row.noise === null || row.noise === undefined ? "n/a" : formatValue(row.noise, row.key)} | ${row.better} | ${formatRelative(row.relative)} |${otherCells}`);
  }
  return lines.join("\n");
}

/**
 * Renders the per category table for every agent.
 * @param scorecard - the scorecard
 */
function categoryTable(scorecard) {
  const lines = ["| Category | Agent | Cells | Pass rate | Mean score | Prompt tokens | Uncached prompt | Completion | Requests | Cache hit | Wall s per task |", "|---|---|---|---|---|---|---|---|---|---|---|"];
  const categories = [...new Set(scorecard.agents.flatMap((agent) => Object.keys(scorecard.cards[agent].perCategory)))];
  for (const category of categories) {
    for (const agent of scorecard.agents) {
      const m = scorecard.cards[agent].perCategory[category];
      if (!m) continue;
      lines.push(`| ${category} | ${agent} | ${m.cells} | ${formatValue(m.passRate, "passRate")} | ${formatValue(m.meanScore, "meanScore")} | ${formatValue(m.promptTokens, "t")} | ${formatValue(m.uncachedPromptTokens, "t")} | ${formatValue(m.completionTokens, "t")} | ${formatValue(m.requests, "t")} | ${formatValue(m.cacheHitRate, "cacheHitRate")} | ${formatValue(m.wallSecondsPerTask, "Seconds")} |`);
    }
  }
  return lines.join("\n");
}

/**
 * Renders the compaction and session details for every agent.
 * @param scorecard - the scorecard
 */
function compactionAndSessions(scorecard) {
  const lines = ["| Agent | Compaction pass rate | Compaction mean score | Requests over window | Compactions (message count drops) | Compactions the agent reported | Cache hit after compaction | Peak prompt tokens on window tasks |", "|---|---|---|---|---|---|---|---|"];
  for (const agent of scorecard.agents) {
    const c = scorecard.cards[agent].compaction;
    lines.push(`| ${agent} | ${formatValue(c.compactionPassRate, "Rate")} | ${formatValue(c.compactionMeanScore, "MeanScore")} | ${c.windowExceededRequests} | ${c.compactions} | ${c.agentReportedCompactions} | ${formatValue(c.cacheHitRateAfterCompaction, "Rate")} | ${formatValue(c.peakPromptTokensWithWindow, "t")} |`);
  }
  lines.push("", "| Agent | Session scenario | Passed | Cells |", "|---|---|---|---|");
  for (const agent of scorecard.agents) {
    for (const [name, s] of Object.entries(scorecard.cards[agent].sessions)) lines.push(`| ${agent} | ${name} | ${s.passed} | ${s.cells} |`);
  }
  return lines.join("\n");
}

/**
 * Renders the failed cell table.
 * @param scorecard - the scorecard
 */
function failedTable(scorecard) {
  if (!scorecard.failed.length) return "No failed cells.";
  const escape = (text) => text.replace(/\|/g, "\\|");
  return ["| Task | Agent | Rep | Score | Reason |", "|---|---|---|---|---|", ...scorecard.failed.map((f) => `| ${f.taskId} | ${f.agent} | ${f.rep} | ${f.score.toFixed(2)} | ${escape(f.reason)} |`)].join("\n");
}

/**
 * Renders the paired bootstrap intervals over tasks, Umbra minus pi, as lines of text.
 * @param bootstrap - { passRate, meanScore, reasoningTokens } or null
 */
function bootstrapLines(bootstrap) {
  if (!bootstrap) return "";
  const points = (b) => `${(b.observed * 100).toFixed(1)} points (95% interval ${(b.low * 100).toFixed(1)} to ${(b.high * 100).toFixed(1)})`;
  const tokens = (b) => `${Math.round(b.observed).toLocaleString("en-US")} (95% interval ${Math.round(b.low).toLocaleString("en-US")} to ${Math.round(b.high).toLocaleString("en-US")})`;
  const lines = [`Paired bootstrap over ${bootstrap.passRate.tasks} tasks (${bootstrap.passRate.resamples.toLocaleString("en-US")} resamples, Umbra minus pi, reported only):`];
  lines.push(`- Pass rate: ${points(bootstrap.passRate)}`, `- Mean score: ${points(bootstrap.meanScore)}`);
  if (bootstrap.reasoningTokens) lines.push(`- Reasoning tokens per rep: ${tokens(bootstrap.reasoningTokens)}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Renders the cells whose commands named a path outside their workspace, with the paths, and
 * the number of commands Umbra's workspace guard refused.
 * @param scorecard - the scorecard
 */
function outsidePathTable(scorecard) {
  const rows = scorecard.agents.flatMap((agent) => scorecard.cards[agent].outsideCells || []);
  const blocked = scorecard.agents.map((agent) => `${agent} ${scorecard.cards[agent].overall.blockedCommands || 0}`).join(", ");
  const escape = (text) => text.replace(/\|/g, "\\|");
  const table = rows.length ? ["| Task | Agent | Rep | Paths |", "|---|---|---|---|", ...rows.map((r) => `| ${r.taskId} | ${r.agent} | ${r.rep} | ${escape(r.paths.slice(0, 6).join(", ")).slice(0, 300)} |`)].join("\n") : "No cell named a path outside its workspace.";
  return `${table}\n\nCommands the workspace guard refused (not run, not counted above): ${blocked}.`;
}

/**
 * Renders the cells that wrote an output file the task names into another folder (task-2766).
 * @param scorecard - the scorecard
 */
function misplacedTable(scorecard) {
  const rows = scorecard.agents.flatMap((agent) => scorecard.cards[agent].misplacedCells || []);
  if (!rows.length) return "No cell wrote an output file the task names into another folder.";
  return ["| Task | Agent | Rep | Passed | Expected -> found |", "|---|---|---|---|---|", ...rows.map((r) => `| ${r.taskId} | ${r.agent} | ${r.rep} | ${r.pass ? "yes" : "no"} | ${r.files.join("; ").replace(/\|/g, "\\|").slice(0, 300)} |`)].join("\n");
}

/**
 * Renders the whole scorecard as markdown.
 * @param scorecard - the scorecard
 * @param comparison - another run's scorecard, or null
 */
export function renderMarkdown(scorecard, comparison) {
  const meta = scorecard.meta || {};
  const sign = scorecard.signTest;
  const hardSign = scorecard.hardSignTest;
  const zeroBand = scorecard.zeroBandRunId ? `Category rows where pi passed every reference cell (band 0) are judged against the reference reps plus the pi reps of ${scorecard.zeroBandRunId}. ` : "";
  const reference = scorecard.referenceRunId ? `pi cells come from the reference run ${scorecard.referenceRunId} (pi ${scorecard.referenceMeta?.versions?.pi || "?"}). ${zeroBand}` : "";
  const reps = Object.entries(scorecard.reps || {}).map(([agent, n]) => `${agent} ${n}`).join(", ");
  const build = meta.umbraBuild ? `Umbra build: ${meta.umbraBuild.bin}, commit ${meta.umbraBuild.commit}${meta.umbraBuild.dirty ? " with uncommitted changes" : ""}${meta.umbraBuild.settings?.length ? `, settings: ${meta.umbraBuild.settings.join("; ")}` : ""}. ` : "";
  const signLine = (label, s) => s ? `${label}: Umbra better on ${s.umbraBetterTasks}, pi better on ${s.piBetterTasks}, tied on ${s.tiedTasks}, two sided p = ${s.pValue.toFixed(3)}.\n` : "";
  const parts = [
    `# Scorecard: ${scorecard.runId}`, "",
    `Cells: ${scorecard.cellCount}. Reps: ${reps}. Agents: ${scorecard.agents.join(", ")}. Model: ${meta.model || "?"}. Versions: umbra ${meta.versions?.umbra || "?"}, pi ${scorecard.referenceMeta?.versions?.pi || meta.versions?.pi || "?"}. Sampling: ${JSON.stringify(meta.sampling || {})}.`, "",
    `${build}${reference}`, "",
    "All token numbers come from the measuring proxy (requests.jsonl). Each value is the mean of the agent's per rep values, so totals are totals per rep. The pi noise band is the largest minus the smallest of pi's per rep values; a difference inside it is a tie (noise). \"Umbra vs pi\" is (Umbra - pi) / pi.", "",
    "## Head to head", "", scorecard.headToHead.length ? headToHeadTable(scorecard, comparison) : "Both agents are needed for the head to head table.", "",
    signLine("Paired sign test over tasks (pass rate across reps)", sign), signLine("Paired sign test over hard tier tasks", hardSign),
    bootstrapLines(scorecard.bootstrap),
    "## Rows where Umbra is behind pi", "", "A row is listed when its verdict is `pi` (worse beyond pi's band) or `tie, pi ahead` (inside the band with pi's mean better). Rows marked (reported) are never listed.", "",
    scorecard.umbraBehind.length ? scorecard.umbraBehind.map((label) => `- ${label}`).join("\n") : "None.", "",
    "## Runs that named a path outside the workspace", "", outsidePathTable(scorecard), "",
    "## Cells whose output file is in another folder", "", misplacedTable(scorecard), "",
    "## Per category", "", categoryTable(scorecard), "",
    "## Compaction and sessions", "", compactionAndSessions(scorecard), "",
    "## Failed cells", "", failedTable(scorecard), "",
  ];
  return parts.join("\n");
}
