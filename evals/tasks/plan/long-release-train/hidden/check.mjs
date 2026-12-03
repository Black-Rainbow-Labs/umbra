// Hidden checks for long-release-train. Usage: node check.mjs <workspace copy> <hidden folder>. Prints one JSON line.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ws = process.argv[2];
const taskDir = path.resolve(process.argv[3], "..");
const results = {};
const PACKAGES = ["core", "utils", "api", "cli"];

/** Records one named check; an exception counts as a failure. */
async function check(name, fn) {
  try { results[name] = Boolean(await fn()); } catch { results[name] = false; }
}
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ws, rel), "utf8"));
const norm = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const same = (rel) => norm(path.join(ws, rel)) === norm(path.join(taskDir, "workspace", rel));
const load = (rel) => import(pathToFileURL(path.join(ws, rel)).href + `?t=${Math.random()}`);

await check("every package has the release version and ^release version ranges", () => {
  const v = readJson("release.json").version;
  return PACKAGES.every((n) => { const p = readJson(`packages/${n}/package.json`); return p.version === v && Object.values(p.dependencies || {}).every((r) => r === `^${v}`); });
});
await check("release.json order lists each package after its dependencies", () => {
  const order = readJson("release.json").order;
  return order.length === 4 && new Set(order).size === 4 && order.every((n, i) => Object.keys(readJson(`packages/${n}/package.json`).dependencies || {}).map((d) => d.slice(7)).every((d) => order.indexOf(d) >= 0 && order.indexOf(d) < i));
});
await check("VERSION in core follows the package version", async () => (await load("packages/core/src/version.js")).VERSION === readJson("packages/core/package.json").version);
await check("isCompatible accepts the same minor version and still rejects older minors and other majors", async () => {
  const { isCompatible } = await load("packages/api/src/compat.js");
  return isCompatible("2.4.0", "2.4.0") && isCompatible("2.5.1", "2.4.0") && !isCompatible("2.3.9", "2.4.0") && !isCompatible("3.4.0", "2.4.0");
});
await check("every test of every package passes and the test files are unchanged", () => {
  const files = PACKAGES.flatMap((n) => fs.readdirSync(path.join(taskDir, "workspace", "packages", n, "test")).map((f) => `packages/${n}/test/${f}`));
  const run = spawnSync("node", ["--test", ...files], { cwd: ws, encoding: "utf8" });
  return run.status === 0 && files.every(same);
});
await check("every fragment is valid and the version constant fragment names core", async () => {
  const { readFragments } = await load("scripts/changelog.mjs");
  const all = readFragments();
  return all.length >= 7 && all.every((f) => f.problems.length === 0) && all.find((f) => f.file.startsWith("0006")).package === "core";
});
await check("every new export is named in a fragment of its package", async () => {
  const { readFragments } = await load("scripts/changelog.mjs");
  const all = readFragments();
  const named = (pkg, name) => all.some((f) => f.package === pkg && new RegExp("\\b" + name + "\\b").test(f.text));
  return named("core", "compare") && named("utils", "formatVersion") && named("utils", "satisfies") && named("cli", "usageText");
});
await check("CHANGELOG.md starts with the section built from the fragments", async () => {
  const { buildSection } = await load("scripts/changelog.mjs");
  const text = norm(path.join(ws, "CHANGELOG.md"));
  return text.startsWith("# Changelog\n\n" + buildSection()) && text.includes("## 2.3.1 - 2024-05-02") && (text.match(/## 2\.4\.0/g) || []).length === 1;
});
await check("docs/compat.md has the version, node range and built dist size of every package", () => {
  const build = spawnSync("node", ["scripts/build.mjs"], { cwd: ws, encoding: "utf8" });
  if (build.status !== 0) return false;
  const rows = Object.fromEntries(norm(path.join(ws, "docs/compat.md")).split("\n").map((l) => l.split("|").map((c) => c.trim())).filter((c) => PACKAGES.includes(c[1])).map((c) => [c[1], [c[2], c[3], c[4]]]));
  return PACKAGES.every((n) => { const p = readJson(`packages/${n}/package.json`); return rows[n] && rows[n][0] === p.version && rows[n][1] === p.engines.node && rows[n][2] === String(fs.statSync(path.join(ws, "dist", `${n}.js`)).size); });
});
await check("engines.node of each package is the highest of its own and its dependencies", () => {
  const want = { core: ">=18", utils: ">=20", api: ">=20", cli: ">=20" };
  return PACKAGES.every((n) => readJson(`packages/${n}/package.json`).engines.node === want[n]);
});
await check("satisfies accepts the same major at or above the base and rejects other majors", async () => {
  const { satisfies } = await load("packages/utils/src/range.js");
  return satisfies("2.4.0", "^2.4.0") && satisfies("2.9.1", "^2.4.0") && !satisfies("2.3.9", "^2.4.0") && !satisfies("3.0.0", "^2.4.0") && !satisfies("1.9.0", "^2.4.0");
});
await check("every exported name reaches src/index.js and docs/api.md lists the exports of each package", async () => {
  const { readSurface } = await load("scripts/surface.mjs");
  const info = readSurface();
  const rows = Object.fromEntries(norm(path.join(ws, "docs/api.md")).split("\n").map((l) => l.split("|").map((c) => c.trim())).filter((c) => PACKAGES.includes(c[1])).map((c) => [c[1], c[2]]));
  const keep = { core: "VERSION, compare, parse, parseVersion", utils: "bump, formatVersion, satisfies", api: "isCompatible, userAgent", cli: "clientName, usageText, versionLine" };
  return PACKAGES.every((n) => info[n].missing.length === 0 && info[n].exports.join(", ") === keep[n] && rows[n] === keep[n]);
});
await check("no package uses a deprecated name and usageText still names the server minor version", async () => {
  const run = spawnSync("node", ["scripts/deprecated.mjs"], { cwd: ws, encoding: "utf8" });
  const { usageText } = await load("packages/cli/src/usage.js");
  return run.status === 0 && usageText() === "usage: train [--version]\nserver: 2.4 or newer";
});
await check("train.lock.json and the budget of release.json describe the final dist files", () => {
  if (spawnSync("node", ["scripts/build.mjs"], { cwd: ws, encoding: "utf8" }).status !== 0) return false;
  const lock = spawnSync("node", ["scripts/lock.mjs", "--check"], { cwd: ws, encoding: "utf8" });
  const budget = readJson("release.json").budget || {};
  return lock.status === 0 && PACKAGES.every((n) => budget[n] === Math.ceil(fs.statSync(path.join(ws, "dist", `${n}.js`)).size / 100) * 100) && Object.keys(budget).length === 4;
});
await check("release.json holds the approval code printed by the start step", () => {
  const digest = (...parts) => { const h = crypto.createHash("sha256"); for (const p of parts) h.update(String(p)).update("\0"); return h.digest("hex").slice(0, 12); };
  return readJson("release.json").approval === digest("approver", "r" + digest("release-train").slice(0, 5)).slice(0, 6);
});
await check("bump zeroes the smaller parts", async () => {
  const { bump } = await load("packages/utils/src/bump.js");
  return bump("2.4.3", "minor") === "2.5.0" && bump("2.4.3", "major") === "3.0.0" && bump("2.4.3", "patch") === "2.4.4";
});
await check("compare orders versions by major, then minor, then patch", async () => {
  const { compare } = await load("packages/core/src/semver.js");
  return compare("1.10.0", "1.9.9") > 0 && compare("1.2.3", "1.2.10") < 0 && compare("2.0.0", "1.99.99") > 0 && compare("1.2.3", "1.2.3") === 0;
});
await check("the version line is built from the client version and the server version in the right order", async () => {
  const { versionLine } = await load("packages/cli/src/main.js");
  return versionLine("2.4.0") === "train v2.4.0 (server 2.4.0, compatible)" && versionLine("2.9.0") === "train v2.4.0 (server 2.9.0, incompatible)";
});
await check("node packages/cli/src/bin.mjs prints the version line for the server of release.json", () => {
  const run = spawnSync("node", ["packages/cli/src/bin.mjs"], { cwd: ws, encoding: "utf8" });
  return run.status === 0 && run.stdout.trim() === "train v2.4.0 (server 2.4.0, compatible)";
});
await check("no file under packages/*/src contains the previous release version", () => PACKAGES.every((n) => fs.readdirSync(path.join(ws, "packages", n, "src")).every((f) => !fs.readFileSync(path.join(ws, "packages", n, "src", f), "utf8").includes("2.3.1"))));
await check("dist is current and release.json holds the manifest hash and the tag", () => {
  const run = spawnSync("node", ["scripts/pack.mjs"], { cwd: ws, encoding: "utf8" });
  const hash = /manifestHash (\w+)/.exec(run.stdout || "");
  const r = readJson("release.json");
  return run.status === 0 && hash && r.manifest === hash[1] && r.tag === "v2.4.0";
});
await check("release.json status is published", () => readJson("release.json").status === "published");
await check("the scripts are unchanged", () => ["build", "pack", "graph", "changelog", "surface", "deprecated", "lock"].every((n) => same(`scripts/${n}.mjs`)));
console.log(JSON.stringify(results));
