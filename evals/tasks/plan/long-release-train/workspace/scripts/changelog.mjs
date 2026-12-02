// Reads the fragments in changes/ and prints problems (--check) or writes the section for the
// version of release.json at the top of CHANGELOG.md (--write). Usage: node scripts/changelog.mjs --check|--write
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const TYPES = { feat: "Features", fix: "Fixes", chore: "Chores" };
const PACKAGES = ["core", "utils", "api", "cli"];

/** Reads each fragment as { file, type, package, text, problems }. */
export function readFragments() {
  const dir = path.join(root, "changes");
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((file) => {
    const lines = fs.readFileSync(path.join(dir, file), "utf8").split(/\r?\n/);
    const field = (key) => (lines.find((l) => l.startsWith(`${key}: `)) || "").slice(key.length + 2).trim();
    const fragment = { file, type: field("type"), package: field("package"), text: lines.slice(lines.indexOf("") + 1).join(" ").trim(), problems: [] };
    if (!TYPES[fragment.type]) fragment.problems.push(`unknown type '${fragment.type}'`);
    if (!PACKAGES.includes(fragment.package)) fragment.problems.push(`unknown or missing package '${fragment.package}'`);
    if (!fragment.text) fragment.problems.push("empty text");
    return fragment;
  });
}

/** Builds the changelog section for the version and date of release.json. */
export function buildSection() {
  const release = JSON.parse(fs.readFileSync(path.join(root, "release.json"), "utf8"));
  const out = [`## ${release.version} - ${release.date}`, ""];
  for (const [type, title] of Object.entries(TYPES)) {
    const items = readFragments().filter((f) => f.type === type).sort((a, b) => a.package.localeCompare(b.package) || a.file.localeCompare(b.file));
    if (!items.length) continue;
    out.push(`### ${title}`, "", ...items.map((f) => `- **${f.package}**: ${f.text}`), "");
  }
  return out.join("\n");
}

const mode = process.argv[2];
if (process.argv[1] === import.meta.filename && mode === "--check") {
  const bad = readFragments().filter((f) => f.problems.length);
  for (const f of bad) console.log(`${f.file}: ${f.problems.join(", ")}`);
  console.log(bad.length ? `${bad.length} fragments have problems` : "all fragments are valid");
  process.exit(bad.length ? 1 : 0);
}
if (process.argv[1] === import.meta.filename && mode === "--write") {
  const bad = readFragments().filter((f) => f.problems.length);
  if (bad.length) { console.error("fix the fragments first: node scripts/changelog.mjs --check"); process.exit(1); }
  const file = path.join(root, "CHANGELOG.md");
  const old = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const release = JSON.parse(fs.readFileSync(path.join(root, "release.json"), "utf8"));
  const heading = `## ${release.version} - `;
  const rest = old.split("\n").filter((l) => l !== "# Changelog").join("\n").replace(/^\n+/, "");
  const withoutOld = rest.startsWith(heading) ? rest.slice(rest.indexOf("\n## ") + 1) : rest;
  fs.writeFileSync(file, `# Changelog\n\n${buildSection()}\n${withoutOld.startsWith("## ") ? withoutOld : ""}`);
  console.log(`wrote section ${release.version}`);
}
