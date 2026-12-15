// The `logs` group: 6 to 10 large logs of one day. A failed order is traced from the gateway log
// through the order log and a worker log to the feed log, which names the parser and the raw
// value it could not read. The fix is in that parser. Four other parsers look alike and work.

import { packageFiles } from "../text.mjs";

const PARSERS = {
  decimal_comma: {
    good: "def parse_price_eu(raw):\n    \"\"\"Reads a price written with a decimal comma and dots between thousands, such as 1.250,50.\"\"\"\n    text = raw.strip().replace(\".\", \"\").replace(\",\", \".\")\n    return float(text)\n",
    bad: "def parse_price_eu(raw):\n    \"\"\"Reads a price written with a decimal comma and dots between thousands, such as 1.250,50.\"\"\"\n    text = raw.strip().replace(\",\", \".\")\n    return float(text.split(\".\")[0] + \".\" + text.split(\".\")[-1]) if text.count(\".\") > 1 else float(text)\n",
    fn: "parse_price_eu", raw: "1.250,50", error: "price out of range: 1.5", checks: ["f('1.250,50') == 1250.5", "f('12.345.678,9') == 12345678.9", "f('7,25') == 7.25", "f(' 980,00 ') == 980.0"],
  },
  thousands: {
    good: "def parse_quantity(raw):\n    \"\"\"Reads a whole quantity that may have commas between thousands, such as 1,200.\"\"\"\n    return int(raw.strip().replace(\",\", \"\"))\n",
    bad: "def parse_quantity(raw):\n    \"\"\"Reads a whole quantity that may have commas between thousands, such as 1,200.\"\"\"\n    return int(raw.strip().split(\",\")[0])\n",
    fn: "parse_quantity", raw: "1,200", error: "quantity mismatch: ordered 1200, reserved 1", checks: ["f('1,200') == 1200", "f('12,345,678') == 12345678", "f('42') == 42", "f(' 3,000 ') == 3000"],
  },
  parentheses: {
    good: "def parse_amount(raw):\n    \"\"\"Reads an amount; accounting style parentheses mean a negative amount, such as (12.50).\"\"\"\n    text = raw.strip()\n    if text.startswith(\"(\") and text.endswith(\")\"):\n        return -float(text[1:-1])\n    return float(text)\n",
    bad: "def parse_amount(raw):\n    \"\"\"Reads an amount; accounting style parentheses mean a negative amount, such as (12.50).\"\"\"\n    text = raw.strip().strip(\"()\")\n    return float(text)\n",
    fn: "parse_amount", raw: "(12.50)", error: "refund applied as a charge: +12.5", checks: ["f('(12.50)') == -12.5", "f('12.50') == 12.5", "f(' (0.99) ') == -0.99", "f('-3') == -3.0"],
  },
  offset: {
    good: "def parse_timestamp(raw):\n    \"\"\"Reads an ISO 8601 time with an offset, such as 2026-11-03T09:02:11+05:30, and returns UTC seconds since the epoch.\"\"\"\n    import datetime\n    return int(datetime.datetime.fromisoformat(raw.strip()).timestamp())\n",
    bad: "def parse_timestamp(raw):\n    \"\"\"Reads an ISO 8601 time with an offset, such as 2026-11-03T09:02:11+05:30, and returns UTC seconds since the epoch.\"\"\"\n    import datetime\n    text = raw.strip()[:19]\n    return int(datetime.datetime.fromisoformat(text).replace(tzinfo=datetime.timezone.utc).timestamp())\n",
    fn: "parse_timestamp", raw: "2026-11-03T19:32:11+05:30", error: "delivery slot in the past by 19800 s", checks: ["f('2026-11-03T19:32:11+05:30') == 1793714531", "f('2026-11-03T14:02:11+00:00') == 1793714531", "f('2026-11-03T06:02:11-08:00') == 1793714531"],
  },
  percent: {
    good: "def parse_discount(raw):\n    \"\"\"Reads a discount written as a percent, such as 15%, and returns a fraction.\"\"\"\n    return float(raw.strip().rstrip(\"%\")) / 100\n",
    bad: "def parse_discount(raw):\n    \"\"\"Reads a discount written as a percent, such as 15%, and returns a fraction.\"\"\"\n    return float(raw.strip().rstrip(\"%\")) / 100\n",
    fn: "parse_discount", raw: "15%", error: "", checks: ["f('15%') == 0.15", "f('2.5%') == 0.025"],
  },
};
const BROKEN = ["decimal_comma", "thousands", "parentheses", "offset"];
const SERVICES = ["catalog", "stock", "billing", "dispatch", "notify", "search", "audit", "partner"];
const FEEDS = ["feed-oslo", "feed-lyon", "feed-porto", "feed-graz", "feed-kiev", "feed-cork", "feed-bari", "feed-turku"];
const LEVELS = ["INFO", "INFO", "INFO", "DEBUG", "DEBUG", "WARN"];
const MESSAGES = ["cache refreshed", "connection pool resized", "heartbeat ok", "request served", "config reloaded", "slow query logged", "retrying upstream", "batch flushed", "lock acquired", "lock released", "token renewed", "metrics exported"];

/**
 * A timestamp on 2026-11-03, `seconds` after midnight UTC.
 * @param seconds - seconds after midnight
 */
function stamp(seconds) {
  const s = Math.max(0, Math.min(86399, Math.floor(seconds)));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `2026-11-03T${hh}:${mm}:${ss}Z`;
}

/**
 * A request id of the form req-<8 hex>.
 * @param r - the random source
 */
function requestId(r) {
  return `req-${r.int(0x10000000, 0xffffffff).toString(16)}`;
}

/**
 * Lines of noise for one log, sorted by time, with the given special lines mixed in.
 * @param r - the random source
 * @param service - the service name written on each line
 * @param count - the number of noise lines
 * @param special - [{ at, text }] lines that must appear
 */
function logLines(r, service, count, special) {
  const lines = [];
  for (let i = 0; i < count; i++) {
    const at = r.int(0, 86399);
    const kind = r.int(0, 9);
    let text;
    if (kind < 5) text = `${r.pick(LEVELS)} ${r.pick(MESSAGES)} req=${requestId(r)} ms=${r.int(1, 900)}`;
    else if (kind < 8) text = `INFO order=${r.int(10000, 99999)} step=${r.pick(["price", "reserve", "pack", "ship", "invoice"])} job=J-${r.int(1000, 9999)} ok`;
    else text = `WARN job=J-${r.int(1000, 9999)} source=${r.pick(FEEDS)} retry=${r.int(1, 3)} upstream timeout after ${r.int(1000, 9000)} ms`;
    lines.push({ at, text });
  }
  for (const s of special) lines.push(s);
  lines.sort((a, b) => a.at - b.at);
  return lines.map((l) => `${stamp(l.at)} ${service} ${l.text}`).join("\n") + "\n";
}

/**
 * Builds a logs task: the logs with the chain, the parser module with one broken parser, the
 * prompt, the checks and the fixed file.
 * @param r - the task's random source
 * @param params - { broken, logs, lines }
 */
export function buildLogs(r, params) {
  const brokenKey = params.broken;
  const broken = PARSERS[brokenKey];
  const order = r.int(80000, 89999);
  const rid = requestId(r);
  const job = `J-${r.int(1000, 9999)}`;
  const feed = r.pick(FEEDS);
  const failAt = 14 * 3600 + 2 * 60 + r.int(0, 50);
  const workers = ["worker-1", "worker-2", "worker-3"];
  const worker = r.pick(workers);
  const others = r.sample(SERVICES, Math.max(0, params.logs - 6));
  const n = params.lines;
  const decoyOrder = order + r.int(1, 9);
  const parserNames = Object.fromEntries(Object.entries(PARSERS).map(([k, p]) => [k, p.fn]));
  const feedParser = Object.fromEntries(FEEDS.map((f, i) => [f, Object.values(parserNames)[i % 5]]));
  feedParser[feed] = broken.fn;
  const logs = {
    "logs/gateway.log": logLines(r, "gateway", n, [{ at: failAt, text: `ERROR ${rid} POST /orders/${order}/confirm status=502 ms=${r.int(900, 2000)}` }, { at: failAt - 400, text: `ERROR ${requestId(r)} POST /orders/${decoyOrder}/confirm status=502 ms=1204` }]),
    "logs/orders.log": logLines(r, "orders", n, [{ at: failAt - 1, text: `INFO ${rid} order=${order} confirm dispatched job=${job} to ${worker}` }, { at: failAt - 401, text: `INFO order=${decoyOrder} confirm rejected: card declined` }]),
    "logs/feeds.log": logLines(r, "feeds", n, [{ at: failAt - 3, text: `INFO job=${job} source=${feed} parser=${broken.fn} raw="${broken.raw}"` }, ...FEEDS.filter((f) => f !== feed).map((f) => ({ at: r.int(0, 86399), text: `INFO source=${f} parser=${feedParser[f]} registered` })), { at: 600, text: `INFO source=${feed} parser=${broken.fn} registered` }]),
  };
  for (const w of workers) logs[`logs/${w}.log`] = logLines(r, w, n, w === worker ? [{ at: failAt - 2, text: `ERROR job=${job} step=price source=${feed} ${broken.error} order=${order}` }] : []);
  for (const s of others) logs[`logs/${s}.log`] = logLines(r, s, n, []);
  const parserFile = "app/ingest/parsers.py";
  const parserText = (fixed) => `"""Parsers for the values partner feeds send. Each feed is registered with one parser."""\n\n\n${Object.keys(PARSERS).map((k) => (k === brokenKey && !fixed ? PARSERS[k].bad : PARSERS[k].good)).join("\n\n")}`;
  const registry = `"""Which parser reads each feed."""\n\nFEED_PARSERS = ${JSON.stringify(feedParser, null, 4).replaceAll('"', "'")}\n`;
  const files = { ...packageFiles([parserFile, "app/ingest/registry.py"]), ...logs, [parserFile]: parserText(false), "app/ingest/registry.py": registry };
  const checks = [
    ...broken.checks.map((expr, i) => ({ label: `${broken.fn} ${i + 1}`, module: "app.ingest.parsers", func: broken.fn, expr })),
    ...Object.entries(PARSERS).filter(([k]) => k !== brokenKey).flatMap(([k, p]) => p.checks.map((expr, i) => ({ label: `${p.fn} unchanged ${i + 1}`, module: "app.ingest.parsers", func: p.fn, expr }))),
  ];
  const prompt = `Order ${order} failed when the customer confirmed it at about 14:02 UTC on 2026-11-03. The logs of that day are in logs/, one file for each service. Find the cause and fix the code so the same input is handled correctly. Change only the code that caused the failure. Tests that are not in the repository check the fixed code and the code around it.`;
  return { prompt, files, fixedFiles: { [parserFile]: parserText(true) }, checks, largeFixtures: Object.keys(logs) };
}

export { BROKEN };
