// Fixed settings of the suite: the model server, the model, and the default sampling.

import os from "node:os";
import path from "node:path";

// EVAL_UPSTREAM=anthropic runs the agents against the Anthropic API instead of the local server
// (task-3017). The proxy then forwards over HTTPS, reads Messages API usage, and changes no
// sampling field.
export const IS_ANTHROPIC = process.env.EVAL_UPSTREAM === "anthropic";
// EVAL_LOCAL_UPSTREAM (`host:port`, default `127.0.0.1:8080`) names the local model server, so a
// second server on the other GPU can run its own suite beside the first.
const [LOCAL_HOST, LOCAL_PORT] = (process.env.EVAL_LOCAL_UPSTREAM || "127.0.0.1:8080").split(":");
export const UPSTREAM = IS_ANTHROPIC ? { host: "api.anthropic.com", port: 443, protocol: "https", api: "anthropic" } : { host: LOCAL_HOST, port: Number(LOCAL_PORT || 8080), protocol: "http", api: "openai" };
export const DEFAULT_MODEL = process.env.EVAL_MODEL || (IS_ANTHROPIC ? "claude-haiku-5-5" : "ninfer-qwen3.8-27b-coletti-v9");
// EVAL_THINKING_OVERRIDE=0 leaves enable_thinking to the agent, for the thinking policy arms
// (task-2617, E12). Those runs are reported apart from the main comparison.
const LOCAL_SAMPLING = { temperature: 0.6, top_p: 0.95, top_k: 20, enableThinking: process.env.EVAL_THINKING_OVERRIDE === "0" ? null : true };
export const DEFAULT_SAMPLING = IS_ANTHROPIC ? null : LOCAL_SAMPLING;
// A cell on a task with a context window fails when a request went over the window. On the Anthropic
// API the rule is off by default (task-3017): Claude Code's first request alone is about 35,000
// tokens, over the 16k and 32k windows, so the rule would fail it by construction. The requests over
// the window are still counted and reported. EVAL_WINDOW_RULE=1 or 0 sets it either way.
export const WINDOW_RULE = process.env.EVAL_WINDOW_RULE ? process.env.EVAL_WINDOW_RULE !== "0" : !IS_ANTHROPIC;
// On the Anthropic API both agents compact at about the same prompt size on a task with a context
// window (task-3017, advice on task-3018). Claude Code compacts at about 67,000 tokens whatever
// CLAUDE_CODE_AUTO_COMPACT_WINDOW below that says, and Umbra compacts at 80% of its
// compaction.context_window, so 84,000 puts Umbra at 67,200. The task's own window is still
// recorded, and requests over it are counted.
export const CLAUDE_COMPACT_WINDOW = Number(process.env.EVAL_CLAUDE_COMPACT_WINDOW || 32768);
export const UMBRA_COMPACT_WINDOW = Number(process.env.EVAL_UMBRA_COMPACT_WINDOW || 84000);
// The cells' work folders. Not under the home folder: Claude Code reads CLAUDE.md files in every
// folder above its working folder, so a work root under C:/Users/<name> gave it that person's
// ~/.claude/CLAUDE.md (task-3026). The root of the drive that holds the home folder has none.
export const WORK_ROOT = process.env.EVAL_WORK_DIR || path.join(path.parse(os.homedir()).root, "umbra-evals-work");

/**
 * Tells whether this run is a hooks arm (task-3172). `node evals/run.mjs run --hooks on` sets
 * `EVAL_HOOKS=on`. Umbra then runs with the task's hooks and no `--no-hooks`, Claude Code and pi get
 * the equivalent hooks, and every other run has hooks off.
 */
export function hooksOn() {
  return process.env.EVAL_HOOKS === "on";
}
