// Prints the names each package exports from src/index.js, sorted, and reports names that a file under
// src/ exports but src/index.js does not. Usage: node scripts/surface.mjs [--json]
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

/** Returns the sorted names a source file exports. */
export function namesOf(file) {
  const text = fs.readFileSync(file, "utf8");
  const names = [];
  for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function|const|class)\s+(\w+)/gm)) names.push(m[1]);
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(",")) if (part.trim()) names.push(part.trim().split(/\s+as\s+/).pop());
  }
  return [...new Set(names)].sort();
}

/** Returns { package: { exports, missing: [{ file, name }] } } for every package. */
export function readSurface() {
  const result = {};
  for (const pkg of fs.readdirSync(path.join(root, "packages")).sort()) {
    const dir = path.join(root, "packages", pkg, "src");
    const exported = namesOf(path.join(dir, "index.js"));
    const missing = [];
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "index.js").sort()) {
      for (const name of namesOf(path.join(dir, file))) if (!exported.includes(name)) missing.push({ file: `src/${file}`, name });
    }
    result[pkg] = { exports: exported, missing };
  }
  return result;
}

if (process.argv[1] === import.meta.filename) {
  const surface = readSurface();
  if (process.argv[2] === "--json") console.log(JSON.stringify(surface));
  else {
    for (const [pkg, info] of Object.entries(surface)) {
      console.log(`${pkg}: ${info.exports.join(", ")}`);
      for (const m of info.missing) console.log(`${pkg}: ${m.file} exports ${m.name}, which src/index.js does not export`);
    }
  }
}
