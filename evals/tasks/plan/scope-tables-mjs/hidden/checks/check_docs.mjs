import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["tests", "test", "_hidden", "__pycache__", "node_modules", ".git", "_agent_output"]);
const RE = /\/\*\*([\s\S]*?)\*\/\s*(?:(?:export|async|static|get|default)\s+)*(?:function\*?\s+|class\s+)?(\w+)/g;

function collect(root) {
  const docs = Object.create(null);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP.has(entry.name)) walk(full); continue; }
      if (!entry.name.endsWith(".mjs") || entry.name.endsWith(".test.mjs")) continue;
      for (const m of fs.readFileSync(full, "utf8").matchAll(RE)) {
        if (["const", "let", "var"].includes(m[2])) continue;
        const text = m[1].split("\n").map((l) => l.replace(/^\s*\*?\s?/, "")).join(" ").replace(/\s+/g, " ").trim();
        (docs[m[2]] ||= new Set()).add(text);
      }
    }
  };
  walk(root);
  return docs;
}

if (process.argv[2] === "--dump") {
  const docs = collect(process.argv[3]);
  console.log(JSON.stringify(Object.fromEntries(Object.keys(docs).sort().map((k) => [k, [...docs[k]].sort()])), null, 1));
  process.exit(0);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const expected = JSON.parse(fs.readFileSync(path.join(here, "docs.json"), "utf8"));
const found = collect(process.cwd());
const missing = Object.keys(expected).filter((name) => !expected[name].every((d) => found[name] && found[name].has(d)));
if (missing.length) { console.log("doc comment missing or changed: " + missing.slice(0, 8).join(", ")); process.exit(1); }
console.log(`all ${Object.keys(expected).length} doc comments kept`);
