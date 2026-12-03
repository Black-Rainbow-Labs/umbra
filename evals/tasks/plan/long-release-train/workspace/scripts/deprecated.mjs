// Lists the uses of names whose doc comment says @deprecated, in files other than the one that defines
// the name and the src/index.js of its package. Exits 1 when there is a use. Usage: node scripts/deprecated.mjs
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

/** Returns every src file as { rel, text, pkg, isIndex }. */
function sourceFiles() {
  const files = [];
  for (const pkg of fs.readdirSync(path.join(root, "packages")).sort()) {
    const dir = path.join(root, "packages", pkg, "src");
    for (const f of fs.readdirSync(dir).filter((n) => /\.m?js$/.test(n)).sort()) {
      files.push({ rel: `packages/${pkg}/src/${f}`, text: fs.readFileSync(path.join(dir, f), "utf8"), pkg, isIndex: f === "index.js" });
    }
  }
  return files;
}

/** Returns the deprecated functions as { name, rel, use } read from the doc comments. */
export function findDeprecated(files) {
  const found = [];
  const pattern = /\/\*\*((?:(?!\*\/)[\s\S])*?)@deprecated\s*([^\n]*)((?:(?!\*\/)[\s\S])*?)\*\/\s*export\s+(?:async\s+)?function\s+(\w+)/g;
  for (const file of files) {
    for (const m of file.text.matchAll(pattern)) found.push({ name: m[4], rel: file.rel, pkg: file.pkg, use: m[2].trim() });
  }
  return found;
}

/** Returns one line for every file that uses a deprecated name. */
export function findUses() {
  const files = sourceFiles();
  const lines = [];
  for (const d of findDeprecated(files)) {
    for (const f of files) {
      if (f.rel === d.rel || (f.pkg === d.pkg && f.isIndex)) continue;
      if (new RegExp("\\b" + d.name + "\\b").test(f.text)) lines.push(`${f.rel} uses ${d.name}, which is deprecated in ${d.rel}: ${d.use}`);
    }
  }
  return lines;
}

if (process.argv[1] === import.meta.filename) {
  const lines = findUses();
  for (const line of lines) console.log(line);
  console.log(lines.length ? `${lines.length} uses of deprecated names` : "no deprecated names are used");
  process.exit(lines.length ? 1 : 0);
}
