#!/usr/bin/env node
// Has the real Umbra binary build one request body for each usage statistics event, then posts
// each body to GA4's validation endpoint, which checks a body and stores nothing. Exits 1 when GA4
// reports any validation message or an event is missing.
//
//   node packaging/telemetry-validate.mjs [path to umbra]
//
// The binary posts to a collector on 127.0.0.1, never to GA4's collection endpoint. The measurement
// id and the API secret are read from src/services/telemetry/payload.rs.

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VALIDATE = "https://www.google-analytics.com/debug/mp/collect";
const EVENTS = ["app_open", "app_close", "feature", "feature_error", "app_crash"];

/**
 * Reads the measurement id and the API secret from the payload source.
 */
function streamKeys() {
  const source = readFileSync(path.join(ROOT, "src/services/telemetry/payload.rs"), "utf8");
  const read = (name) => source.match(new RegExp(`pub const ${name}: &str = "([^"]+)"`))[1];
  return { id: read("MEASUREMENT_ID"), secret: read("API_SECRET") };
}

/**
 * Starts a collector that keeps every body posted to it.
 * @param bodies - receives the bodies
 */
function startCollector(bodies) {
  const server = http.createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => {
      bodies.push(text);
      response.writeHead(204).end();
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/**
 * Runs umbra with telemetry on, posting to the collector, in a fake home folder. It runs
 * asynchronously, so the collector in this process can answer while it runs. Resolves to the exit
 * code and the standard error text.
 * @param umbra - the binary
 * @param home - the fake home folder
 * @param url - the collector
 * @param args - the command line
 */
function runUmbra(umbra, home, url, args) {
  const env = { ...process.env, UMBRA_HOME_OVERRIDE: home, UMBRA_TELEMETRY: "on", UMBRA_TELEMETRY_URL: url, UMBRA_UPDATE_CHECK: "0", UMBRA_MEMORY: "0", NO_COLOR: "1" };
  delete env.CI;
  delete env.UMBRA_EVAL;
  return new Promise((resolve, reject) => {
    const child = spawn(umbra, args, { env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stderr }));
  });
}

/**
 * Runs a session that uses bash, a failing edit and a command past its timeout, then a start
 * after a crash, so every event is built.
 * @param umbra - the binary
 * @param scratch - a folder for the run
 * @param url - the collector
 */
async function buildEvents(umbra, scratch, url) {
  const home = path.join(scratch, "home");
  const work = path.join(scratch, "work");
  mkdirSync(path.join(home, ".umbra"), { recursive: true });
  mkdirSync(work, { recursive: true });
  writeFileSync(path.join(work, "a.txt"), "one\n");
  writeFileSync(path.join(home, ".umbra", "config.toml"), "edit_tool = true\nfinish_check = false\n[environment]\ntimeout = 1\n");
  const script = path.join(scratch, "script.json");
  writeFileSync(script, JSON.stringify([
    { content: "", tool_calls: [{ name: "edit", arguments: { path: "a.txt", old_text: "not there", new_text: "x" } }] },
    { content: "", tool_calls: [{ name: "bash", arguments: { command: "sleep 20" } }] },
    "Done.",
  ]));
  const model = `replay/${script.replace(/\\/g, "/")}`;
  const run = await runUmbra(umbra, home, url, ["-m", model, "-y", "--no-mcp", "--exit-immediately", "--cwd", work, "-o", path.join(scratch, "run.traj.json"), "edit a file"]);
  if (run.status !== 0) throw new Error(`the session exited with ${run.status}: ${run.stderr}`);
  writeFileSync(path.join(home, ".umbra", "telemetry", "crash.txt"), "panic\n");
  await runUmbra(umbra, home, url, ["models"]);
}

/**
 * Posts one body to the validation endpoint and returns its validation messages.
 * @param keys - the measurement id and secret
 * @param body - the request body
 */
async function validate(keys, body) {
  const response = await fetch(`${VALIDATE}?measurement_id=${keys.id}&api_secret=${keys.secret}`, { method: "POST", headers: { "content-type": "application/json" }, body });
  if (!response.ok) throw new Error(`the validation endpoint answered HTTP ${response.status}`);
  return (await response.json()).validationMessages || [];
}

/**
 * Builds the bodies, validates each one, and prints what GA4 said.
 */
async function main() {
  const umbra = process.argv[2] || path.join(ROOT, "target", "debug", process.platform === "win32" ? "umbra.exe" : "umbra");
  const bodies = [];
  const server = await startCollector(bodies);
  const scratch = mkdtempSync(path.join(os.tmpdir(), "umbra-telemetry-validate-"));
  try {
    await buildEvents(umbra, scratch, `http://127.0.0.1:${server.address().port}/mp/collect`);
  } finally {
    server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
  const keys = streamKeys();
  const seen = new Set();
  let failures = 0;
  for (const body of bodies) {
    const names = JSON.parse(body).events.map((e) => e.name);
    names.forEach((name) => seen.add(name));
    const messages = await validate(keys, body);
    console.log(`${names.join(", ")}: ${messages.length === 0 ? "valid" : JSON.stringify(messages)}`);
    failures += messages.length;
  }
  const missing = EVENTS.filter((name) => !seen.has(name));
  if (missing.length > 0) console.log(`missing events: ${missing.join(", ")}`);
  if (failures > 0 || missing.length > 0) process.exit(1);
  console.log(`${bodies.length} bodies, ${seen.size} event names, no validation messages`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
