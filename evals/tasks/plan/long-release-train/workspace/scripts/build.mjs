// Builds dist/<package>.js for every package in the order of release.json and writes dist/.stamp.json,
// which records what each file was built from. Usage: node scripts/build.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readPackages } from "./graph.mjs";

const root = path.resolve(import.meta.dirname, "..");

/** Returns a short hash of every file under a package's src folder and its version. */
export function sourceHash(name, version) {
  const dir = path.join(root, "packages", name, "src");
  const h = crypto.createHash("sha256").update(version);
  for (const file of fs.readdirSync(dir).sort()) h.update(file).update(fs.readFileSync(path.join(dir, file)));
  return h.digest("hex").slice(0, 12);
}

/** Builds every package, refusing an order in which a package comes before one it depends on. */
function build() {
  const release = JSON.parse(fs.readFileSync(path.join(root, "release.json"), "utf8"));
  const packages = readPackages();
  release.order.forEach((name, i) => {
    for (const dep of packages[name].deps) {
      if (release.order.indexOf(dep) > i) throw new Error(`release.json order: ${name} depends on ${dep}, which comes later`);
    }
  });
  if (release.order.length !== Object.keys(packages).length) throw new Error("release.json order must list every package once");
  fs.mkdirSync(path.join(root, "dist"), { recursive: true });
  const stamp = {};
  for (const name of release.order) {
    const dir = path.join(root, "packages", name, "src");
    const body = fs.readdirSync(dir).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
    fs.writeFileSync(path.join(root, "dist", `${name}.js`), `// @train/${name} ${packages[name].version}\n${body}`);
    stamp[name] = sourceHash(name, packages[name].version);
  }
  fs.writeFileSync(path.join(root, "dist", ".stamp.json"), JSON.stringify(stamp, null, 2) + "\n");
  console.log(`built ${release.order.join(", ")}`);
}

if (process.argv[1] === import.meta.filename) build();
