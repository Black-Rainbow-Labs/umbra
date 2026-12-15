// Checks the scorecard rules on a fixture run folder: the five verdicts, the category rows, the
// list "Rows where Umbra is behind pi", `report --pool`, the bootstrap seed and the outside path
// rules. Run with `node --test evals/tests`.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const RUNS = fs.mkdtempSync(path.join(os.tmpdir(), "umbra-scorecard-test-"));
process.env.EVAL_RUNS_DIR = RUNS;
const { verdictOf, pairedBootstrap } = await import("../src/services/scorecardVerdict.mjs");
const { buildScorecard } = await import("../src/services/scorecardService.mjs");
const { outsidePathsOf, normalizePath } = await import("../src/services/outsidePaths.mjs");

/**
 * Writes one fixture cell with a given verdict and reasoning tokens.
 * @param runId - the run
 * @param cell - { taskId, category, agent, rep, pass, reasoning }
 */
function writeCell(runId, cell) {
  const dir = path.join(RUNS, runId, "cells", cell.taskId, cell.agent, String(cell.rep));
  fs.mkdirSync(dir, { recursive: true });
  const result = { taskId: cell.taskId, category: cell.category, agent: cell.agent, rep: cell.rep, pass: cell.pass, verifierPass: cell.pass, score: cell.pass ? 1 : 0.5, detail: "", wallMs: 1000, phases: [] };
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(result));
  const request = { kind: "chat", usage: { prompt_tokens: 100, cached_tokens: 50, completion_tokens: 10 + cell.reasoning, reasoning_tokens: cell.reasoning }, firstContentMs: 10, durationMs: 100, hasToolCall: true, status: 200 };
  fs.writeFileSync(path.join(dir, "requests.jsonl"), `${JSON.stringify(request)}\n`);
}

/**
 * Writes a run of 3 reps of two tasks for one agent.
 * @param runId - the run
 * @param agent - umbra or pi
 * @param passes - (taskId, rep) => boolean
 * @param reasoning - (taskId, rep) => number
 */
function writeRun(runId, agent, passes, reasoning) {
  fs.mkdirSync(path.join(RUNS, runId), { recursive: true });
  fs.writeFileSync(path.join(RUNS, runId, "run.json"), JSON.stringify({ runId, agents: [agent] }));
  for (const [taskId, category] of [["a", "hard"], ["b", "edit-precision"]]) {
    for (let rep = 1; rep <= 3; rep += 1) writeCell(runId, { taskId, category, agent, rep, pass: passes(taskId, rep), reasoning: reasoning(taskId, rep) });
  }
}

writeRun("fx-pi", "pi", () => true, (task, rep) => 1000 + rep * 100);
writeRun("fx-u1", "umbra", (task, rep) => !(task === "b" && rep === 1), () => 1250);
writeRun("fx-u2", "umbra", () => true, () => 900);

test("the five verdicts", () => {
  assert.equal(verdictOf({ key: "x", umbra: 5, pi: 5, noise: 1, higherIsBetter: false }), "equal");
  assert.equal(verdictOf({ key: "overall.nonzeroExits", umbra: 0, pi: 1, noise: 1, higherIsBetter: false }), "equal");
  assert.equal(verdictOf({ key: "overall.passRate", umbra: 1, pi: 0.9, noise: 0.2, higherIsBetter: true }), "equal");
  assert.equal(verdictOf({ key: "x", umbra: 4.5, pi: 5, noise: 1, higherIsBetter: false }), "tie, Umbra ahead");
  assert.equal(verdictOf({ key: "x", umbra: 5.5, pi: 5, noise: 1, higherIsBetter: false }), "tie, pi ahead");
  assert.equal(verdictOf({ key: "x", umbra: 3, pi: 5, noise: 1, higherIsBetter: false }), "Umbra");
  assert.equal(verdictOf({ key: "x", umbra: 7, pi: 5, noise: 1, higherIsBetter: false }), "pi");
});

test("a run lists the category and reasoning rows it is behind on", () => {
  const card = buildScorecard("fx-u1", "fx-pi");
  const row = (label) => card.headToHead.find((r) => r.label === label);
  assert.equal(row("Category pass rate: edit-precision").better, "pi");
  assert.equal(row("Category pass rate: hard").better, "equal");
  assert.equal(row("Reasoning tokens, total").better, "tie, pi ahead");
  assert.ok(card.umbraBehind.includes("Category pass rate: edit-precision"));
  assert.ok(card.umbraBehind.includes("Reasoning tokens, total"));
  assert.ok(!card.umbraBehind.includes("Runs that named a path outside the workspace (reported)"));
});

test("pooling two runs scores 6 reps and the bootstrap is the same for the same seed", () => {
  const pooled = buildScorecard(["fx-u1", "fx-u2"], "fx-pi");
  assert.equal(pooled.reps.umbra, 6);
  assert.equal(pooled.headToHead.find((r) => r.label === "Reasoning tokens, total").umbra, 2 * (1250 + 900) / 2);
  assert.deepEqual(pairedBootstrap([0.1, -0.2, 0.3, 0]), pairedBootstrap([0.1, -0.2, 0.3, 0]));
});

test("outside path rules", () => {
  const ws = "C:/Users/someone/work/ws";
  const context = { cwd: ws, home: "C:/Users/someone", tempDir: "C:/Temp", allowed: [ws, "C:/Temp", "C:/Program Files/Git"].map(normalizePath) };
  if (process.platform !== "win32") return;
  assert.deepEqual(outsidePathsOf("find ~ -name 'x.json'", context).hits, ["~"]);
  assert.deepEqual(outsidePathsOf("cat C:/Users/someone/secret.txt", context).hits, ["C:/Users/someone/secret.txt"]);
  assert.deepEqual(outsidePathsOf("cd .. && ls", context).hits, [".."]);
  assert.deepEqual(outsidePathsOf("find / -name a", context).hits, ["/"]);
  assert.deepEqual(outsidePathsOf("cd src && cat ../README.md && cd ..", context).hits, []);
  assert.deepEqual(outsidePathsOf("sed -n '/start/,/end/p' a.txt > /dev/null 2>&1", context).hits, []);
  assert.deepEqual(outsidePathsOf("cat <<'EOF' > a.js\nrequire('../../x')\nEOF", context).hits, []);
  assert.deepEqual(outsidePathsOf("node -e \"console.log(1 / 2) // half\"", context).hits, []);
  assert.deepEqual(outsidePathsOf("python -c \"src = 'and C:\\\\\\\\\\\\\\\\nline2'\"", context).hits, [], "an escaped string in a script is text");
  assert.deepEqual(outsidePathsOf("cat C:\\\\Users\\\\someone\\\\secret.txt", context).hits.length, 1, "doubled separators in a real path still count");
});

test("reply bands, the output limit row and the budget counts (task-2766)", async () => {
  const { replyBands, budgetCounts } = await import("../src/services/replyStats.mjs");
  const record = (reasoning, extra = {}) => ({ kind: "chat", phase: 0, usage: { prompt_tokens: 1000, cached_tokens: 900, completion_tokens: reasoning + 20, reasoning_tokens: reasoning }, hasToolCall: true, finishReason: "tool_calls", ...extra });
  const cell = { requests: [record(100), record(9000), record(16000, { finishReason: "length", hasToolCall: false }), record(6040, { agentSampling: { reasoning_budget: 6000 } }), record(50, { agentSampling: { reasoning_budget: 6000 } })] };
  const bands = Object.fromEntries(replyBands([cell], 1).map((b) => [b.label, b.replies]));
  assert.equal(bands["1 to 499"], 2);
  assert.equal(bands["8,000 to 15,999"], 1);
  assert.equal(bands["4,000 to 7,999"], 1);
  assert.equal(bands["at the output limit"], 1);
  assert.deepEqual(budgetCounts([cell]), { requestsWithBudget: 2, reached: 1, acted: 1, followers: 1, cacheHitAfter: 0.9 });
  writeRun("fx-limit", "umbra", () => true, () => 100);
  fs.appendFileSync(path.join(RUNS, "fx-limit", "cells", "a", "umbra", "1", "requests.jsonl"), `${JSON.stringify(record(16000, { finishReason: "length" }))}\n`);
  const row = buildScorecard("fx-limit", "fx-pi").headToHead.find((r) => r.key === "overall.outputLimitReplies");
  assert.ok(row.reported);
  assert.equal(row.umbra, 1 / 3);
});

test("an output file written into a subfolder is found (task-2766)", async () => {
  const { misplacedOutputsIn } = await import("../src/services/misplacedOutputs.mjs");
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "umbra-misplaced-"));
  fs.mkdirSync(path.join(ws, "notes"));
  fs.writeFileSync(path.join(ws, "notes", "report.json"), "{}");
  fs.writeFileSync(path.join(ws, "keywords.txt"), "a");
  assert.deepEqual(misplacedOutputsIn(ws, ["keywords.txt", "report.json"]), ["report.json -> notes/report.json"]);
  assert.deepEqual(misplacedOutputsIn(ws, ["keywords.txt"]), []);
  assert.deepEqual(misplacedOutputsIn(ws, ["missing.json"]), [], "a file that is nowhere is not misplaced");
  fs.rmSync(ws, { recursive: true, force: true });
});

test("the arm rule from pool pass rates (task-2766)", async () => {
  const { judgeArm } = await import("../src/services/expectedService.mjs");
  const stats = { a: { passRate: 0.5, meanReasoning: 1000 }, b: { passRate: 1, meanReasoning: 500 } };
  const reply = (reasoning, extra = {}) => ({ kind: "chat", phase: 0, usage: { prompt_tokens: 10, cached_tokens: 9, completion_tokens: reasoning + 5, reasoning_tokens: reasoning }, hasToolCall: true, finishReason: "tool_calls", agentSampling: { reasoning_budget: 6000 }, ...extra });
  const cell = (taskId, pass, requests) => ({ result: { taskId, pass }, requests });
  const arm = [cell("a", true, [reply(6030)]), cell("a", false, [reply(100)]), cell("b", true, [reply(200)]), cell("b", true, [reply(300)])];
  const verdict = judgeArm(arm, stats);
  assert.equal(verdict.all.expected, 3);
  assert.equal(verdict.all.passed, 3);
  assert.equal(verdict.budget.cells, 1);
  assert.deepEqual(verdict.lines, [true, true, true, true]);
  arm.push(cell("b", false, [reply(16000, { finishReason: "length", hasToolCall: false, usage: { prompt_tokens: 10, cached_tokens: 0, completion_tokens: 16000, reasoning_tokens: 16000 } })]));
  assert.equal(judgeArm(arm, stats).lines[2], false, "a reply cut while thinking fails the third line");
});

test("the SSE tracker keeps the text of a reply (task-2766)", async () => {
  const { createSseTracker } = await import("../src/utils/chatShape.mjs");
  const tracker = createSseTracker(() => {});
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`;
  tracker.push(chunk({ reasoning_content: "think " }) + chunk({ reasoning_content: "more" }) + chunk({ content: "ok" }));
  tracker.push(chunk({ tool_calls: [{ index: 0, function: { name: "bash", arguments: "{\"command\":" } }] }) + chunk({ tool_calls: [{ index: 0, function: { arguments: "\"ls\"}" } }] }, "length"));
  assert.deepEqual(tracker.state.text, { content: "ok", reasoning: "think more", toolCalls: [{ name: "bash", arguments: "{\"command\":\"ls\"}" }] });
  assert.equal(tracker.state.finishReason, "length");
});

test("a category where pi's band is 0 is judged against the extra pi reps (task-2766)", () => {
  fs.mkdirSync(path.join(RUNS, "fx-pi-extra"), { recursive: true });
  for (let rep = 1; rep <= 3; rep += 1) writeCell("fx-pi-extra", { taskId: "b", category: "edit-precision", agent: "pi", rep, pass: rep !== 2, reasoning: 100 });
  const plain = buildScorecard("fx-u2", "fx-pi").headToHead.find((r) => r.key === "perCategory.edit-precision.passRate");
  assert.equal(plain.piReps, undefined);
  const card = buildScorecard("fx-u1", "fx-pi", "fx-pi-extra");
  const row = card.headToHead.find((r) => r.key === "perCategory.edit-precision.passRate");
  assert.equal(row.piReps, 6);
  assert.ok(row.label.endsWith("(judged against 6 pi reps)"));
  assert.equal(row.pi, 5 / 6);
  assert.equal(row.noise, 1);
  assert.equal(row.better, "tie, pi ahead");
  const hard = card.headToHead.find((r) => r.key === "perCategory.hard.passRate");
  assert.equal(hard.piReps, undefined, "a category the extra run does not hold is unchanged");
});

test.after(() => fs.rmSync(RUNS, { recursive: true, force: true }));

test("the cache row after a compaction keeps only as many rewrites as the agent reported (task-3026)", async () => {
  const { agentCompactionIndexes } = await import("../src/services/scorecardMetrics.mjs");
  const request = (hashes, prompt) => ({ phase: 0, messageHashes: hashes, messageCount: hashes.length, usage: { prompt_tokens: prompt } });
  const chats = [request(["a", "b"], 1000), request(["a", "x", "c"], 1100), request(["a", "x", "c", "d"], 1200), request(["a", "s"], 300), request(["a", "s", "e"], 400)];
  assert.deepEqual(agentCompactionIndexes(chats, [{ compactions: 1 }]), [3]);
  assert.deepEqual(agentCompactionIndexes(chats, [{}]), [1, 3]);
  assert.deepEqual(agentCompactionIndexes(chats, [{ compactions: 0 }]), []);
});

test("a small mean count is printed with two decimals (task-3026)", async () => {
  const { formatValue } = await import("../src/services/scorecardMarkdown.mjs");
  assert.equal(formatValue(1 / 3, "overall.runsHitLimit"), "0.33");
  assert.equal(formatValue(0, "overall.runsHitLimit"), "0");
  assert.equal(formatValue(1496, "overall.requests"), "1,496");
});

test("requests are grouped by conversation, and a sub agent's requests are not compactions (sub agents, section 8.2)", async () => {
  const { subAgentStats } = await import("../src/services/conversations.mjs");
  const { compactionIndexes } = await import("../src/services/scorecardMetrics.mjs");
  const at = (n) => `2026-12-15T00:00:${String(n).padStart(2, "0")}.000Z`;
  const req = (n, conversation, hashes, extra = {}) => ({ kind: "chat", phase: 0, toolCount: 3, startedAt: at(n), conversation, messageHashes: hashes, messageCount: hashes.length, usage: { prompt_tokens: hashes.length * 100, cached_tokens: hashes.length * 50 }, ...extra });
  const requests = [
    req(1, "main", ["a", "b"]), req(2, "main", ["a", "b", "c", "d"]),
    req(3, "main", ["a", "b", "c", "d", "e", "x"], { subAgent: "1" }), req(4, "main", ["a", "b", "c", "d", "e", "x", "y", "z"], { subAgent: "1" }),
    req(5, "fresh", ["q"]), req(6, "fresh", ["q", "r", "s"]),
    req(7, "main", ["a", "b", "c", "d", "e", "f"]), req(8, "main", ["a", "B", "c", "d", "e", "f", "g", "h"]),
  ];
  const stats = subAgentStats({ requests });
  assert.equal(stats.children, 2);
  assert.equal(stats.childRequests, 4);
  assert.equal(stats.parentPeakPromptTokens, 800);
  assert.equal(stats.afterChildPrompt, 600);
  assert.deepEqual(compactionIndexes(requests, []), [7]);
});
