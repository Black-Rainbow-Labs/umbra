// Writes (--write), prints (--print) or compares (--check) train.lock.json, which records the version, the
// node range, the dependency ranges and the dist file size and hash of every package.
// It refuses when dist/ was built from other sources. Usage: node scripts/lock.mjs --write|--print|--check
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readPackages } from "./graph.mjs";
import { sourceHash } from "./build.mjs";

const root = path.resolve(import.meta.dirname, "..");
const lockFile = path.join(root, "train.lock.json");

/** Returns the text of the lock file for the current packages and dist files. */
export function lockText() {
  const stampFile = path.join(root, "dist", ".stamp.json");
  if (!fs.existsSync(stampFile)) throw new Error("dist is missing, run node scripts/build.mjs");
  const stamp = JSON.parse(fs.readFileSync(stampFile, "utf8"));
  const packages = readPackages();
  const out = {};
  for (const name of Object.keys(packages).sort()) {
    if (stamp[name] !== sourceHash(name, packages[name].version)) throw new Error(`dist is stale for ${name}, run node scripts/build.mjs`);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "packages", name, "package.json"), "utf8"));
    const dist = fs.readFileSync(path.join(root, "dist", `${name}.js`));
    out[name] = { version: pkg.version, node: pkg.engines.node, dependencies: pkg.dependencies, dist: { bytes: dist.length, hash: crypto.createHash("sha256").update(dist).digest("hex").slice(0, 12) } };
  }
  return JSON.stringify({ packages: out }, null, 2) + "\n";
}

if (process.argv[1] === import.meta.filename) {
  const mode = process.argv[2];
  try {
    const text = lockText();
    if (mode === "--print") process.stdout.write(text);
    else if (mode === "--write") { fs.writeFileSync(lockFile, text); console.log("wrote train.lock.json"); }
    else if (mode === "--check") {
      const have = fs.existsSync(lockFile) ? fs.readFileSync(lockFile, "utf8").replace(/\r\n/g, "\n") : null;
      if (have === null) { console.error("train.lock.json is missing, run node scripts/lock.mjs --write"); process.exit(1); }
      if (have !== text) { console.error("train.lock.json does not match the packages and dist files, run node scripts/lock.mjs --write"); process.exit(1); }
      console.log("train.lock.json is current");
    } else { console.error("usage: node scripts/lock.mjs --write|--print|--check"); process.exit(2); }
  } catch (error) { console.error(error.message); process.exit(1); }
}
