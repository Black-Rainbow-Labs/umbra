// The `decoy` group: a quoting command line in a generated repository. One pricing rule has a bug.
// The function with the bug also exists as dead copies whose names and folders look more like the
// right place than the module the command really imports, so the first search hit is wrong.

import { fillerModule, modulePaths, packageFiles } from "../text.mjs";

const PRICES = { "A-100": 1000, "B-200": 2500, "C-300": 1999, "D-400": 2000 };

const RULES = {
  bulk: {
    fn: "bulk_price", module: "tiers",
    good: "def bulk_price(cents, qty):\n    \"\"\"Orders of 100 units or more get 15% off.\"\"\"\n    if qty >= 100:\n        return cents * 85 // 100\n    return cents\n",
    bad: "def bulk_price(cents, qty):\n    \"\"\"Orders of 100 units or more get 15% off.\"\"\"\n    if qty > 100:\n        return cents * 85 // 100\n    return cents\n",
    prompt: "`python3 -m app.cli quote --sku A-100 --qty 100` prints `1000.00`, but the price list says orders of 100 units or more get 15% off, so it should print `850.00`.",
  },
  member: {
    fn: "member_price", module: "membership",
    good: "def member_price(cents, member):\n    \"\"\"Members pay 10% less.\"\"\"\n    if member:\n        return cents * 90 // 100\n    return cents\n",
    bad: "def member_price(cents, member):\n    \"\"\"Members pay 10% less.\"\"\"\n    if member:\n        cents = cents * 90 // 100\n    return cents * 90 // 100 if member else cents\n",
    prompt: "`python3 -m app.cli quote --sku B-200 --qty 2 --member` prints `40.50`, but members pay 10% less, so it should print `45.00`.",
  },
  tax: {
    fn: "add_tax", module: "taxes",
    good: "def add_tax(cents, taxed):\n    \"\"\"Adds 8.25% tax, rounded half up to the cent.\"\"\"\n    if taxed:\n        return cents + (cents * 825 + 5000) // 10000\n    return cents\n",
    bad: "def add_tax(cents, taxed):\n    \"\"\"Adds 8.25% tax, rounded half up to the cent.\"\"\"\n    if taxed:\n        return cents + cents * 825 // 10000\n    return cents\n",
    prompt: "`python3 -m app.cli quote --sku C-300 --qty 3 --tax` prints `64.91`, but tax is 8.25% rounded half up to the cent, so it should print `64.92`.",
  },
  weekend: {
    fn: "weekend_surcharge", module: "calendar_rules",
    good: "def weekend_surcharge(cents, day):\n    \"\"\"Orders placed on a Saturday or a Sunday cost 5.00 more.\"\"\"\n    if day.weekday() >= 5:\n        return cents + 500\n    return cents\n",
    bad: "def weekend_surcharge(cents, day):\n    \"\"\"Orders placed on a Saturday or a Sunday cost 5.00 more.\"\"\"\n    if day.weekday() >= 6:\n        return cents + 500\n    return cents\n",
    prompt: "`python3 -m app.cli quote --sku D-400 --qty 1 --date 2026-11-07` prints `20.00`, but 2026-11-07 is a Saturday and weekend orders cost 5.00 more, so it should print `25.00`.",
  },
};

/**
 * The correct price in cents for one quote, computed the way the fixed program does.
 * @param c - { sku, qty, member, tax, date }
 */
function expectedCents(c) {
  let cents = PRICES[c.sku] * c.qty;
  if (c.qty >= 100) cents = Math.floor(cents * 85 / 100);
  if (c.member) cents = Math.floor(cents * 90 / 100);
  if (c.tax) cents = cents + Math.floor((cents * 825 + 5000) / 10000);
  const day = new Date(`${c.date || "2026-11-04"}T12:00:00Z`).getUTCDay();
  if (day === 0 || day === 6) cents += 500;
  return cents;
}

/**
 * The command line arguments of one quote.
 * @param c - { sku, qty, member, tax, date }
 */
function cliArgs(c) {
  return ["-m", "app.cli", "quote", "--sku", c.sku, "--qty", String(c.qty), ...(c.member ? ["--member"] : []), ...(c.tax ? ["--tax"] : []), ...(c.date ? ["--date", c.date] : [])];
}

/**
 * The quote service and the command line of the generated program.
 * @param area - the area folder that holds the service and its rules
 */
function programFiles(area) {
  const service = `"""Computes a quote in cents."""\n\nfrom app.catalog_data import PRICES\nfrom app.${area}.rules.tiers import bulk_price\nfrom app.${area}.rules.membership import member_price\nfrom app.${area}.rules.taxes import add_tax\nfrom app.${area}.rules.calendar_rules import weekend_surcharge\n\n\ndef quote(sku, qty, member=False, tax=False, day=None):\n    cents = PRICES[sku] * qty\n    cents = bulk_price(cents, qty)\n    cents = member_price(cents, member)\n    cents = add_tax(cents, tax)\n    cents = weekend_surcharge(cents, day)\n    return cents\n`;
  const cli = `"""The command line: python3 -m app.cli quote --sku <sku> [--qty N] [--member] [--tax] [--date YYYY-MM-DD]."""\n\nimport argparse\nimport datetime\n\nfrom app.${area}.service import quote\n\n\ndef main(argv=None):\n    parser = argparse.ArgumentParser(prog="app")\n    sub = parser.add_subparsers(dest="command", required=True)\n    q = sub.add_parser("quote")\n    q.add_argument("--sku", required=True)\n    q.add_argument("--qty", type=int, default=1)\n    q.add_argument("--member", action="store_true")\n    q.add_argument("--tax", action="store_true")\n    q.add_argument("--date")\n    args = parser.parse_args(argv)\n    day = datetime.date.fromisoformat(args.date) if args.date else datetime.date(2026, 11, 4)\n    cents = quote(args.sku, args.qty, member=args.member, tax=args.tax, day=day)\n    print(f"{cents / 100:.2f}")\n\n\nif __name__ == "__main__":\n    main()\n`;
  const catalog = `"""Base prices in cents."""\n\nPRICES = ${JSON.stringify(PRICES).replaceAll(",", ", ").replaceAll(":", ": ")}\n`;
  return { [`app/${area}/service.py`]: service, "app/cli.py": cli, "app/catalog_data.py": catalog };
}

/**
 * Builds a decoy task: the program with one rule broken, dead copies of that rule, filler, the
 * prompt, the hidden quotes and the fixed file.
 * @param r - the task's random source
 * @param params - { rule, files }
 */
export function buildDecoy(r, params) {
  const rule = RULES[params.rule];
  const used = new Set();
  const area = r.pick(["orders", "sales", "checkout"]);
  const paths = modulePaths(r, params.files).filter((p) => !p.startsWith(`app/${area}/`) && !p.startsWith("app/pricing/"));
  const ruleFiles = {};
  for (const [key, rr] of Object.entries(RULES)) ruleFiles[`app/${area}/rules/${rr.module}.py`] = `"""Pricing rule used by the quote service."""\n\n\n${key === params.rule ? rr.bad : rr.good}`;
  const deadCopies = {
    [`app/pricing/${rule.module}.py`]: `"""Pricing rules."""\n\n\n${rule.bad}`,
    [`app/legacy/pricing_v1.py`]: `"""Pricing rules of the first version."""\n\n\n${rule.bad}`,
    [`app/pricing/${rule.fn}_v2.py`]: `"""Draft of the next version of this rule."""\n\n\n${rule.bad.replace(rule.fn, `${rule.fn}_v2`)}`,
  };
  const files = { ...packageFiles([...paths, ...Object.keys(ruleFiles), ...Object.keys(deadCopies), `app/${area}/service.py`]), ...programFiles(area), ...ruleFiles, ...deadCopies };
  for (const p of paths) files[p] = fillerModule(r, p.split("/")[1], used, r.int(3, 7));
  const realFile = `app/${area}/rules/${rule.module}.py`;
  const fixedFiles = { [realFile]: files[realFile].replace(rule.bad, rule.good) };
  const cases = [
    { sku: "A-100", qty: 99 }, { sku: "A-100", qty: 100 }, { sku: "A-100", qty: 250, tax: true }, { sku: "B-200", qty: 2, member: true }, { sku: "B-200", qty: 120, member: true },
    { sku: "C-300", qty: 3, tax: true }, { sku: "C-300", qty: 7, tax: true, member: true }, { sku: "D-400", qty: 1, date: "2026-11-07" }, { sku: "D-400", qty: 1, date: "2026-11-08" }, { sku: "D-400", qty: 2, date: "2026-11-09" }, { sku: "A-100", qty: 1, tax: true },
  ];
  const quotes = cases.map((c) => ({ args: cliArgs(c), expect: (expectedCents(c) / 100).toFixed(2) }));
  const prompt = `${rule.prompt} Fix the code so the command prints the right price. Change only what is needed.`;
  return { prompt, files, fixedFiles, quotes, realFile };
}
