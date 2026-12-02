// Writes artifacts/manifest.json for the files in dist/ and prints the manifest hash.
// Refuses when dist/ was built from different sources or versions. Usage: node scripts/pack.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readPackages } from "./graph.mjs";
import { sourceHash } from "./build.mjs";

const root = path.resolve(import.meta.dirname, "..");
const stampFile = path.join(root, "dist", ".stamp.json");
if (!fs.existsSync(stampFile)) { console.error("dist is missing, run node scripts/build.mjs"); process.exit(1); }
const stamp = JSON.parse(fs.readFileSync(stampFile, "utf8"));
const packages = readPackages();
for (const name of Object.keys(packages)) {
  if (stamp[name] !== sourceHash(name, packages[name].version)) {
    console.error(`dist is stale for ${name}, run node scripts/build.mjs`);
    process.exit(1);
  }
}
const release = JSON.parse(fs.readFileSync(path.join(root, "release.json"), "utf8"));
const files = {};
for (const name of Object.keys(packages).sort()) {
  files[`${name}.js`] = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, "dist", `${name}.js`))).digest("hex").slice(0, 12);
}
const manifest = { version: release.version, files };
const manifestHash = crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex").slice(0, 12);
fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
fs.writeFileSync(path.join(root, "artifacts", "manifest.json"), JSON.stringify({ ...manifest, manifestHash }, null, 2) + "\n");
console.log(`manifestHash ${manifestHash}`);
