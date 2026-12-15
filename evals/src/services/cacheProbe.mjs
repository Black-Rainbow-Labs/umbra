// The prompt cache probe of the sub agents design (tasks/umbra-sub-agents-tdd.md, section 9.1, step 0b).
// It sends a fixed order of requests straight to the eval server and records the cached tokens of
// each one, which shows whether the server keeps a conversation's cache while another conversation
// runs (`cache_keeps`) and whether a conversation that shares a prefix reads it.
//
// Conversations: A is a system message of about 500 tokens and a user message of about 20,000
// tokens of text that does not repeat. A2 is A plus a short turn, A3 is A plus a different turn.
// B is a different conversation with its own system message and a user message of about 5,000
// tokens. B2 shares A's system message and has its own user message of about 5,000 tokens.
// Order: A, A2, A3, A2, B, A2, B2, A2, twice. Each request has max_tokens 8 and thinking off. Haiku 5.5
// refuses a temperature field, so none is sent.

import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { readAccessToken } from "../utils/anthropicAuth.mjs";
import { DEFAULT_MODEL } from "../utils/config.mjs";
import { runDir } from "../repositories/runRepository.mjs";

const ORDER = ["A", "A2", "A3", "A2", "B", "A2", "B2", "A2"];
const CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude.";

/**
 * A seeded generator of 32 bit numbers, so the probe text is the same on every run.
 * @param seed - the seed
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Text of about `tokens` tokens made of random syllable words, so no part of it repeats and no
 * cache of another prompt can match it.
 * @param tokens - the approximate size in tokens
 * @param seed - the seed
 */
export function probeText(tokens, seed) {
  const next = mulberry32(seed);
  const syllables = ["ka", "ro", "mi", "tu", "sel", "van", "dor", "pi", "le", "zu", "nar", "fo", "gri", "ash", "bel", "cy", "om", "tra", "ux", "we"];
  const words = [];
  for (let i = 0; i < tokens * 0.23; i++) {
    const length = 2 + Math.floor(next() * 3);
    let word = "";
    for (let s = 0; s < length; s++) word += syllables[Math.floor(next() * syllables.length)];
    words.push(word);
  }
  return words.join(" ");
}

/**
 * The request bodies of the five conversations.
 * @param model - the model id
 */
export function probeBodies(model) {
  const systemA = [{ type: "text", text: CLAUDE_CODE_IDENTITY }, { type: "text", text: `Probe system text A. ${probeText(500, 11)}`, cache_control: { type: "ephemeral" } }];
  const systemB = [{ type: "text", text: CLAUDE_CODE_IDENTITY }, { type: "text", text: `Probe system text B. ${probeText(500, 12)}`, cache_control: { type: "ephemeral" } }];
  const user = (text) => ({ role: "user", content: [{ type: "text", text, cache_control: { type: "ephemeral" } }] });
  const plainUser = (text) => ({ role: "user", content: [{ type: "text", text }] });
  const base = (system, messages) => ({ model, max_tokens: 8, thinking: { type: "disabled" }, system, messages });
  const aText = `Read this and reply OK. ${probeText(20000, 21)}`;
  return {
    A: base(systemA, [user(aText)]),
    A2: base(systemA, [plainUser(aText), { role: "assistant", content: "OK" }, user("Say the word blue.")]),
    A3: base(systemA, [plainUser(aText), { role: "assistant", content: "OK" }, user("Name a number between 3 and 9.")]),
    B: base(systemB, [user(`Read this and reply OK. ${probeText(5000, 31)}`)]),
    B2: base(systemA, [user(`Read this and reply OK. ${probeText(5000, 41)}`)]),
  };
}

/**
 * Sends one Messages API request with the Claude Code login and returns its usage.
 * @param body - the request body
 * @param token - the access token
 */
function sendMessage(body, token) {
  const payload = JSON.stringify(body);
  const headers = { "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "oauth-2025-04-20", authorization: `Bearer ${token}`, "content-length": Buffer.byteLength(payload) };
  return new Promise((resolve, reject) => {
    const req = https.request({ host: "api.anthropic.com", port: 443, path: "/v1/messages", method: "POST", headers }, (res) => {
      let text = "";
      res.on("data", (chunk) => { text += chunk; });
      res.on("end", () => { try { const json = JSON.parse(text); if (res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 400)}`)); else resolve(json.usage); } catch (error) { reject(error); } });
    });
    req.on("error", reject);
    req.end(payload);
  });
}

/**
 * Runs the probe order twice, writes probe.json into the run folder and prints a table.
 * @param runId - the run folder name
 */
export async function runCacheProbe(runId) {
  const bodies = probeBodies(DEFAULT_MODEL);
  const rows = [];
  for (let round = 1; round <= 2; round++) {
    for (const name of ORDER) {
      const usage = await sendMessage(bodies[name], readAccessToken());
      const prompt = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
      rows.push({ round, name, prompt, cached: usage.cache_read_input_tokens || 0, written: usage.cache_creation_input_tokens || 0, uncached: usage.input_tokens || 0, at: new Date().toISOString() });
    }
  }
  const dir = runDir(runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "probe.json"), JSON.stringify({ model: DEFAULT_MODEL, order: ORDER, rows }, null, 2));
  const lines = ["| Round | Request | Prompt tokens | Cache read | Cache write | Uncached |", "|---|---|---|---|---|---|", ...rows.map((r) => `| ${r.round} | ${r.name} | ${r.prompt} | ${r.cached} | ${r.written} | ${r.uncached} |`)];
  return lines.join("\n");
}
