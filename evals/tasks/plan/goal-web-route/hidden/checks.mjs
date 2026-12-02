import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WS = process.env.WORKSPACE_DIR;
const FIXED = "2031-05-06T07:08:09.000Z";
const checks = {};
const read = (rel) => fs.readFileSync(path.join(WS, rel), "utf8").replace(/\r\n/g, "\n");

/** Loads a fresh app with a fixed clock and one widget w1 named "Gear" with color red and size 3. */
async function freshApp() {
  const url = pathToFileURL(path.join(WS, "src", "app.mjs")).href + "?v=" + Math.random();
  const { createApp } = await import(url);
  const app = createApp({ now: () => FIXED });
  const make = await app.handle({ method: "POST", path: "/widgets", body: { name: "Gear", color: "red", size: 3 }, scopes: ["widgets:write"], actor: "setup" });
  if (make.status !== 201) throw new Error("setup failed");
  app.audit.entries.length = 0;
  return app;
}

const dup = (app, id, body, scopes = ["widgets:read", "widgets:write"]) => app.handle({ method: "POST", path: `/widgets/${id}/duplicate`, body, scopes, actor: "tester" });

checks.duplicate_returns_201_copy = async () => {
  const app = await freshApp();
  const res = await dup(app, "w1");
  const body = res.body || {};
  const stored = app.store.widgets.get(body.id);
  return res.status === 201 && body.id && body.id !== "w1" && body.color === "red" && body.size === 3 && !!stored && app.store.widgets.has("w1");
};
checks.default_and_given_name = async () => {
  const app = await freshApp();
  const a = await dup(app, "w1");
  const b = await dup(app, "w1", { name: "Cog" });
  return a.body.name === "Gear (copy)" && b.body.name === "Cog" && app.store.widgets.get("w1").name === "Gear";
};
checks.unknown_original_is_404 = async () => {
  const app = await freshApp();
  const res = await dup(app, "w99");
  return res.status === 404 && (await dup(app, "w1")).status === 201;
};
checks.errors_use_the_error_body = async () => {
  const app = await freshApp();
  const res = await dup(app, "w99");
  return res.body?.error?.code === "not_found" && typeof res.body.error.message === "string" && (await dup(app, "w1")).status === 201;
};
checks.requires_the_write_scope = async () => {
  const app = await freshApp();
  const denied = await dup(app, "w1", undefined, ["widgets:read"]);
  return denied.status === 403 && denied.body?.error?.code === "forbidden" && app.store.widgets.size === 1;
};
checks.invalid_name_is_validation_failed = async () => {
  const app = await freshApp();
  for (const body of [{ name: "" }, { name: 5 }, { name: "x".repeat(41) }, { name: "ok", extra: 1 }]) {
    const res = await dup(app, "w1", body);
    if (res.status !== 422 || res.body?.error?.code !== "validation_failed") return false;
  }
  const bad = await dup(app, "w1", { name: "" });
  return JSON.stringify(bad.body.error.fields) === JSON.stringify(["name"]) && app.store.widgets.size === 1;
};
checks.audit_entry_written_once_on_success_only = async () => {
  const app = await freshApp();
  await dup(app, "w99");
  await dup(app, "w1", { name: "" });
  if (app.audit.entries.length !== 0) return false;
  const res = await dup(app, "w1");
  const entries = app.audit.entries;
  return entries.length === 1 && entries[0].action === "widget.duplicate" && entries[0].detail?.id === res.body.id && entries[0].actor === "tester";
};
checks.ids_and_time_come_from_the_context = async () => {
  const app = await freshApp();
  const res = await dup(app, "w1");
  const next = await dup(app, "w1");
  return res.body.createdAt === FIXED && res.body.id === "w2" && next.body.id === "w3";
};
checks.docs_table_row = async () => {
  const rows = read("docs/api.md").split("\n").filter((line) => line.startsWith("|")).slice(2);
  const cells = rows.map((line) => line.split("|").slice(1, -1).map((c) => c.trim()));
  const found = cells.some((c) => c[0] === "POST" && c[1] === "/widgets/:id/duplicate" && c[2] === "widgets:write" && c[3].length > 3);
  const key = (c) => c[1] + "\u0000" + c[0];
  const sorted = [...cells].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return found && JSON.stringify(sorted) === JSON.stringify(cells);
};
checks.changelog_line_under_unreleased = async () => {
  const match = /## Unreleased\n([\s\S]*?)\n## /.exec(read("CHANGELOG.md"));
  return !!match && /^- api: Added `POST \/widgets\/:id\/duplicate`\.$/m.test(match[1]);
};
checks.test_file_added_and_passes = async () => {
  const file = path.join(WS, "test", "widgets-duplicate.test.mjs");
  if (!fs.existsSync(file)) return false;
  const run = spawnSync("node", ["--test", "--test-reporter=tap", "test/widgets-duplicate.test.mjs"], { cwd: WS, encoding: "utf8", timeout: 60000 });
  const tests = /# pass (\d+)/.exec(run.stdout || "");
  return run.status === 0 && !!tests && Number(tests[1]) >= 2;
};
checks.existing_tests_still_pass = async () => {
  const run = spawnSync("node", ["--test"], { cwd: WS, encoding: "utf8", timeout: 120000 });
  return run.status === 0;
};

for (const [name, fn] of Object.entries(checks)) {
  let ok = false;
  try { ok = !!(await fn()); } catch { ok = false; }
  console.log("CHECK", name, ok ? "ok" : "FAIL");
}
