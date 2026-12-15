// The credential and the child environment for agents that call the Anthropic API (task-3017).
// Both agents use the Claude Code login saved on this machine. Only the access token is handed
// over; the refresh token stays where it is, because a refresh replaces the refresh token that the
// person's own Claude Code depends on.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CREDENTIALS_FILE = process.env.EVAL_CLAUDE_CREDENTIALS || path.join(os.homedir(), ".claude", ".credentials.json");
// Variables of the outer Claude Code session that must not reach an agent under test: they tell a
// Claude Code that it is a child of another session and name that session's messaging socket.
const DROPPED_PREFIXES = ["CLAUDECODE", "CLAUDE_CODE_", "CLAUDE_AGENT_", "CLAUDE_PID", "CLAUDE_EFFORT", "CLAUDE_SKIP_TOKEN", "AI_AGENT", "ANTHROPIC_"];

/**
 * Reads the access token of the Claude Code login, read fresh for every phase so a token the
 * outer session refreshed during a long run is picked up. Throws when there is none or it expires
 * within two minutes.
 */
export function readAccessToken() {
  if (process.env.EVAL_ANTHROPIC_TOKEN) return process.env.EVAL_ANTHROPIC_TOKEN;
  const oauth = readCredentials().claudeAiOauth || {};
  if (!oauth.accessToken) throw new Error(`${CREDENTIALS_FILE} has no claudeAiOauth.accessToken`);
  if (oauth.expiresAt && oauth.expiresAt < Date.now() + 120000) throw new Error(`the Claude Code login in ${CREDENTIALS_FILE} expires at ${new Date(oauth.expiresAt).toISOString()}; run any claude command to refresh it`);
  return oauth.accessToken;
}

/**
 * Returns the time the saved access token expires, in ms, or null.
 */
export function accessTokenExpiry() {
  try { return readCredentials().claudeAiOauth?.expiresAt || null; } catch { return null; }
}

/**
 * Reads the saved Claude Code login. Claude Code on macOS keeps it in the login Keychain under
 * "Claude Code-credentials" and writes no `.credentials.json`, so the Keychain is read when the
 * file does not exist.
 */
function readCredentials() {
  if (fs.existsSync(CREDENTIALS_FILE) || process.platform !== "darwin") return JSON.parse(fs.readFileSync(CREDENTIALS_FILE, "utf8"));
  const found = spawnSync("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`no ${CREDENTIALS_FILE} and no "Claude Code-credentials" entry in the Keychain`);
  return JSON.parse(found.stdout);
}

/**
 * Returns a copy of this process's environment without the outer Claude Code session's variables
 * and without any Anthropic setting, so each adapter sets exactly what its agent gets.
 */
export function cleanChildEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !DROPPED_PREFIXES.some((prefix) => key.toUpperCase().startsWith(prefix))));
}
