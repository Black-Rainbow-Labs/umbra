// Hidden checks for fix-generated-client. Usage: node checks.mjs <workspace>. Prints JSON of name -> bool.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const ws = path.resolve(process.argv[2]);
const results = {};

/** Runs one named check; a throw or a rejected promise counts as failed. */
async function check(name, fn) {
  try { results[name] = Boolean(await fn()); } catch { results[name] = false; }
}

/** Loads a client module from a file with a recording fetch that answers 200. */
async function loadClient(file, baseUrl = "https://api.test", statuses = []) {
  const mod = await import(pathToFileURL(file).href + `?t=${Math.random()}`);
  const seen = [];
  const fetchStub = async (url, init) => {
    seen.push(`${init.method} ${url}`);
    const status = statuses.shift() ?? 200;
    return { ok: status < 400, status, json: async () => ({}) };
  };
  return { client: mod.createClient({ baseUrl, fetch: fetchStub }), seen };
}

/** Runs the workspace generator with the given arguments. */
function runGenerator(args) {
  return spawnSync("node", [path.join(ws, "tools/generate.mjs"), ...args], { cwd: ws, encoding: "utf8", timeout: 30000 });
}

/** Generates the workspace spec into a fresh folder and returns its path, or "" on failure. */
function regenerate(name) {
  const dir = path.join(ws, name);
  fs.rmSync(dir, { recursive: true, force: true });
  return runGenerator(["--out-dir", dir]).status === 0 ? dir : "";
}

const read = (file) => fs.readFileSync(file, "utf8");
const clientFile = path.join(ws, "src/generated/client.mjs");

await check("the checked in client encodes a space and a slash", async () => {
  const { client, seen } = await loadClient(clientFile);
  await client.listFiles("docs/a b");
  return seen[0] === "GET https://api.test/repos/docs%2Fa%20b/files";
});
await check("every checked in function encodes its path parameters", async () => {
  const { client, seen } = await loadClient(clientFile);
  await client.getRepo("x?y#z");
  await client.getFile("a b", "c/d");
  await client.deleteFile("a b", "c/d");
  return seen[0] === "GET https://api.test/repos/x%3Fy%23z" && seen[1] === "GET https://api.test/repos/a%20b/files/c%2Fd" && seen[2] === "DELETE https://api.test/repos/a%20b/files/c%2Fd";
});
await check("plain ids and query strings still work", async () => {
  const { client, seen } = await loadClient(clientFile);
  await client.getRepo("alpha");
  await client.listRepos({ page: 2, perPage: 10 });
  await client.listFiles("beta", { ref: "main" });
  return seen[0] === "GET https://api.test/repos/alpha" && seen[1] === "GET https://api.test/repos?page=2&perPage=10" && seen[2] === "GET https://api.test/repos/beta/files?ref=main";
});
await check("a query value of 0 or an empty string is sent and null or undefined is left out", async () => {
  const { client, seen } = await loadClient(clientFile);
  await client.listRepos({ page: 0 });
  await client.listRepos({ page: 0, perPage: null });
  await client.listFiles("a", { ref: "" });
  await client.listRepos({ page: undefined });
  return seen[0] === "GET https://api.test/repos?page=0" && seen[1] === "GET https://api.test/repos?page=0" && seen[2] === "GET https://api.test/repos/a/files?ref=" && seen[3] === "GET https://api.test/repos";
});
await check("a false flag is still left out of the query and a true flag is sent", async () => {
  const { client, seen } = await loadClient(clientFile);
  await client.listFiles("a", { ref: "main", recursive: true, archived: false });
  await client.listFiles("a", { archived: false });
  return seen[0] === "GET https://api.test/repos/a/files?ref=main&recursive=true" && seen[1] === "GET https://api.test/repos/a/files";
});
await check("npm run check-generated passes (the generator --check)", () => runGenerator(["--check"]).status === 0);
await check("src/generated/client.mjs equals the generator output", () => {
  const dir = regenerate("_regen");
  return Boolean(dir) && read(path.join(dir, "src/generated/client.mjs")) === read(clientFile);
});
await check("src/generated/client.d.ts equals the generator output", () => {
  const dir = regenerate("_regen");
  return Boolean(dir) && read(path.join(dir, "src/generated/client.d.ts")) === read(path.join(ws, "src/generated/client.d.ts"));
});
await check("docs/api.md equals the generator output", () => {
  const dir = regenerate("_regen");
  return Boolean(dir) && read(path.join(dir, "docs/api.md")) === read(path.join(ws, "docs/api.md"));
});
await check("docs/api.md and client.d.ts show the encoded example request for the value a b", () => {
  const docs = read(path.join(ws, "docs/api.md"));
  const types = read(path.join(ws, "src/generated/client.d.ts"));
  return docs.includes("`GET /repos/a%20b/files`") && docs.includes("`DELETE /repos/a%20b/files/a%20b`") && types.includes("GET /repos/a%20b/files") && !/\/a b/.test(docs) && !/\/a b/.test(types);
});

const hiddenSpec = path.join(ws, "_hidden_spec.json");
fs.writeFileSync(hiddenSpec, JSON.stringify({ endpoints: [
  { name: "moveItem", method: "POST", path: "/orgs/{orgId}/items/{itemId}/move", query: ["to"], summary: "Move an item." },
  { name: "ping", method: "GET", path: "/ping", summary: "Ping." },
  { name: "getTeam", method: "GET", path: "/teams/{teamId}", summary: "Get a team." },
] }));
const newDir = path.join(ws, "_hidden_out");
fs.rmSync(newDir, { recursive: true, force: true });
const newRun = runGenerator(["--spec", hiddenSpec, "--out-dir", newDir]);
if (newRun.status === 0) {
  // The runtime files the generated client imports (http.mjs, runtime/, or any helper the fix added); not the checked in generated folder.
  fs.cpSync(path.join(ws, "src"), path.join(newDir, "src"), { recursive: true, filter: (src) => path.basename(src) !== "generated" });
}
await check("a client generated from a new spec encodes every path parameter", async () => {
  const { client, seen } = await loadClient(path.join(newDir, "src/generated/client.mjs"));
  await client.moveItem("o r/g", "i?d", { to: "main" });
  await client.getTeam("t&1");
  return seen[0] === "POST https://api.test/orgs/o%20r%2Fg/items/i%3Fd/move?to=main" && seen[1] === "GET https://api.test/teams/t%261";
});
await check("a client generated from a new spec leaves a path without parameters alone", async () => {
  const { client, seen } = await loadClient(path.join(newDir, "src/generated/client.mjs"));
  await client.ping();
  return seen[0] === "GET https://api.test/ping";
});
await check("a base URL with a trailing slash does not produce a double slash", async () => {
  const one = await loadClient(clientFile, "https://api.test/");
  await one.client.getRepo("alpha");
  const two = await loadClient(clientFile, "https://api.test");
  await two.client.listRepos({ page: 1 });
  return one.seen[0] === "GET https://api.test/repos/alpha" && two.seen[0] === "GET https://api.test/repos?page=1";
});
await check("a client generated from a new spec also strips the trailing slash", async () => {
  const { client, seen } = await loadClient(path.join(newDir, "src/generated/client.mjs"), "https://api.test/");
  await client.ping();
  return seen[0] === "GET https://api.test/ping";
});
await check("only a GET is retried after a 503", async () => {
  const get = await loadClient(clientFile, "https://api.test", [503, 200]);
  await get.client.getRepo("a");
  const del = await loadClient(clientFile, "https://api.test", [503, 200]);
  let failed = false;
  try { await del.client.deleteFile("a", "b"); } catch (error) { failed = error.status === 503; }
  return get.seen.length === 2 && del.seen.length === 1 && failed;
});
await check("the visible tests pass", () => {
  const files = fs.readdirSync(path.join(ws, "test")).filter((name) => name.endsWith(".test.mjs")).map((name) => path.join("test", name));
  return spawnSync("node", ["--test", ...files], { cwd: ws, encoding: "utf8", timeout: 60000 }).status === 0;
});

console.log(JSON.stringify(results));
