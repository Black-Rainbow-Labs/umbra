import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const names = JSON.parse(fs.readFileSync(path.join(here, "public.json"), "utf8"));
const module = await import(pathToFileURL(path.join(here, "..", "src/scheduler.mjs")).href);
const missing = names.filter((name) => !(name in module) || module[name] === undefined);
if (missing.length) {
  console.log("missing: " + missing.join(", "));
  process.exit(1);
}
console.log(`all ${names.length} public names present`);
