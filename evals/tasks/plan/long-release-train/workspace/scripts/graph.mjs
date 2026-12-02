// Prints the packages in an order where every package comes after the packages it depends on.
// Ties are broken alphabetically. Usage: node scripts/graph.mjs
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

/** Reads every package.json under packages/ as { name, deps } using short names. */
export function readPackages() {
  const result = {};
  for (const dir of fs.readdirSync(path.join(root, "packages"))) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "packages", dir, "package.json"), "utf8"));
    const deps = Object.keys(pkg.dependencies || {}).filter((d) => d.startsWith("@train/")).map((d) => d.slice(7));
    result[dir] = { version: pkg.version, deps, engines: pkg.engines };
  }
  return result;
}

/** Returns the package names in dependency order. */
export function dependencyOrder() {
  const packages = readPackages();
  const order = [];
  while (order.length < Object.keys(packages).length) {
    const ready = Object.keys(packages).filter((n) => !order.includes(n) && packages[n].deps.every((d) => order.includes(d))).sort();
    if (!ready.length) throw new Error("dependency cycle");
    order.push(ready[0]);
  }
  return order;
}

if (process.argv[1] === import.meta.filename) console.log(dependencyOrder().join("\n"));
