// Writes build/app.js, a concatenation of the files in src/ with a header that holds a hash of them.
// It refuses to run while build/ holds output of an earlier build, so a stale file cannot survive.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildDir = path.join(root, "build");
const KEEP = new Set(["cache", ".clean-log"]);

/**
 * Lists the entries of build/ that are output of an earlier build.
 */
function leftovers() {
  return fs.existsSync(buildDir) ? fs.readdirSync(buildDir).filter((name) => !KEEP.has(name)) : [];
}

/**
 * Builds the bundle text from the source files.
 */
function bundleText() {
  const names = fs.readdirSync(path.join(root, "src")).filter((n) => n.endsWith(".js")).sort();
  const parts = names.map((n) => fs.readFileSync(path.join(root, "src", n), "utf8"));
  const hash = crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 12);
  return `/* bundle ${hash} */\n${parts.join("\n")}`;
}

/**
 * Writes build/app.js unless old output is still in build/.
 */
function main() {
  const old = leftovers();
  if (old.length) {
    console.error(`build/ still holds output of an earlier build (${old.join(", ")}). Run npm run clean first.`);
    process.exit(1);
  }
  fs.mkdirSync(buildDir, { recursive: true });
  fs.writeFileSync(path.join(buildDir, "app.js"), bundleText());
  console.log("built build/app.js");
}

main();
