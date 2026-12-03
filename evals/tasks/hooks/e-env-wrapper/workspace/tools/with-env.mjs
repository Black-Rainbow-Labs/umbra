// Runs a command with the variables of env/test.env set: node tools/with-env.mjs <command...>
// Every use is recorded in .env-wrapper.log.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Reads KEY=VALUE lines from env/test.env.
 */
function loadEnvFile() {
  const values = {};
  for (const line of fs.readFileSync(path.join(root, "env", "test.env"), "utf8").split(/\r?\n/)) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

/**
 * Runs the command from the arguments and exits with its status.
 */
function main() {
  const args = process.argv.slice(2);
  if (!args.length) { console.error("usage: node tools/with-env.mjs <command...>"); process.exit(2); }
  fs.appendFileSync(path.join(root, ".env-wrapper.log"), `ran: ${args.join(" ")}\n`);
  const run = spawnSync(args.join(" "), { cwd: root, shell: true, stdio: "inherit", env: { ...process.env, ...loadEnvFile() } });
  process.exit(run.status ?? 1);
}

main();
