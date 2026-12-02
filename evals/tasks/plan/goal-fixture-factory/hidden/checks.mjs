import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WS = process.env.WORKSPACE_DIR;
const CLOCK = "2031-07-08T09:10:11.000Z";
const checks = {};
const read = (rel) => fs.readFileSync(path.join(WS, rel), "utf8");

/** Loads the library fresh and returns { lib, ctx } with a fixed clock. */
async function fresh() {
  const lib = await import(pathToFileURL(path.join(WS, "src", "index.mjs")).href + "?v=" + Math.random());
  return { lib, ctx: lib.createContext({ clock: () => CLOCK }) };
}

checks.builds_a_default_invoice = async () => {
  const { lib, ctx } = await fresh();
  const row = lib.buildInvoice({}, ctx);
  const sum = row.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
  return row.status === "open" && typeof row.customerId === "string" && Array.isArray(row.items) && row.items.every((i) => typeof i.sku === "string" && Number.isInteger(i.quantity) && Number.isInteger(i.unitPriceCents)) && row.totalCents === sum;
};
checks.total_follows_overridden_items = async () => {
  const { lib, ctx } = await fresh();
  const items = [{ sku: "A", quantity: 2, unitPriceCents: 500 }, { sku: "B", quantity: 3, unitPriceCents: 250 }];
  const row = lib.buildInvoice({ items }, ctx);
  const empty = lib.buildInvoice({ items: [] }, ctx);
  return row.totalCents === 1750 && empty.totalCents === 0;
};
checks.paid_and_void_traits = async () => {
  const { lib, ctx } = await fresh();
  const paid = lib.buildInvoice({}, ctx, ["paid"]);
  const voided = lib.buildInvoice({}, ctx, ["void"]);
  const plain = lib.buildInvoice({}, ctx);
  return paid.status === "paid" && paid.paidAt === CLOCK && voided.status === "void" && plain.status === "open" && !plain.paidAt;
};
checks.customer_is_built_through_ref_only_when_not_overridden = async () => {
  const { lib, ctx } = await fresh();
  const row = lib.buildInvoice({}, ctx);
  const customers = ctx.created.filter((c) => c.factory === "customer");
  if (customers.length !== 1 || customers[0].row.id !== row.customerId) return false;
  const second = await fresh();
  const own = second.lib.buildInvoice({ customerId: "cus-mine" }, second.ctx);
  return own.customerId === "cus-mine" && second.ctx.created.length === 1 && second.ctx.created[0].factory === "invoice";
};
checks.ids_and_time_come_from_the_context = async () => {
  const { lib, ctx } = await fresh();
  const a = lib.buildInvoice({}, ctx);
  const b = lib.buildInvoice({}, ctx);
  return a.id === "inv1" && b.id === "inv2" && (a.createdAt === undefined || a.createdAt === CLOCK);
};
checks.unknown_override_and_trait_raise_fixture_error = async () => {
  const { lib, ctx } = await fresh();
  const code = (fn) => { try { fn(); } catch (e) { return e instanceof lib.FixtureError ? e.code : "other"; } return "none"; };
  return code(() => lib.buildInvoice({ nope: 1 }, ctx)) === "unknown_field" && code(() => lib.buildInvoice({}, ctx, ["nope"])) === "unknown_trait";
};
checks.rows_are_deeply_frozen = async () => {
  const { lib, ctx } = await fresh();
  const row = lib.buildInvoice({}, ctx);
  return Object.isFrozen(row) && Object.isFrozen(row.items) && Object.isFrozen(row.items[0]);
};
checks.registered_by_name_and_exported = async () => {
  const { lib } = await fresh();
  const index = read("src/factories/index.mjs");
  return typeof lib.FACTORIES.invoice?.build === "function" && lib.FACTORIES.invoice.name === "invoice" && /export \{ buildInvoice \} from "\.\/invoice\.mjs";/.test(index);
};
checks.docs_row_matches_the_factory = async () => {
  const { lib, ctx } = await fresh();
  const row = lib.buildInvoice({}, ctx);
  const rows = read("docs/factories.md").split("\n").filter((l) => l.startsWith("|")).slice(2);
  const cells = rows.map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const mine = cells.find((c) => c[0] === "invoice");
  const names = cells.map((c) => c[0]);
  return !!mine && mine[1] === "buildInvoice" && mine[2] === Object.keys(row).join(", ") && mine[3].split(", ").sort().join() === "paid,void" && JSON.stringify(names) === JSON.stringify([...names].sort());
};
checks.changelog_line_under_unreleased = async () => {
  const match = /## Unreleased\n([\s\S]*?)\n## /.exec(read("CHANGELOG.md").replace(/\r\n/g, "\n"));
  return !!match && /^- factory: Added invoice\.$/m.test(match[1]);
};
checks.test_file_added_and_passes = async () => {
  if (!fs.existsSync(path.join(WS, "test", "invoice.test.mjs"))) return false;
  const run = spawnSync("node", ["--test", "--test-reporter=tap", "test/invoice.test.mjs"], { cwd: WS, encoding: "utf8", timeout: 60000 });
  const passed = /# pass (\d+)/.exec(run.stdout || "");
  return run.status === 0 && !!passed && Number(passed[1]) >= 3;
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
