"""Step runner. Usage: python tool.py <step> [arguments]

Each accepted step is appended to journal.jsonl with a value computed from the files it
checked and from the value of the step before it. A step whose earlier step is missing is
refused. A step whose check fails prints what is wrong and writes nothing, so it can be
run again after the fix.
"""
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
JOURNAL = os.path.join(ROOT, "journal.jsonl")
sys.path.insert(0, ROOT)


class Refused(Exception):
    """Raised by a step whose check failed; the message says what to fix."""


def digest(*parts):
    """Returns a short hash of the given parts, used to chain step values."""
    h = hashlib.sha256()
    for part in parts:
        h.update(part if isinstance(part, bytes) else str(part).encode("utf-8"))
        h.update(b"\0")
    return h.hexdigest()[:12]


def file_digest(relative):
    """Returns a short hash of a file in the workspace, ignoring line ending style."""
    path = os.path.join(ROOT, relative)
    if not os.path.exists(path):
        return "missing"
    with open(path, "rb") as handle:
        return digest(handle.read().replace(b"\r\n", b"\n"))


def read_text(relative):
    """Returns the text of a workspace file, or an empty string when it is missing."""
    path = os.path.join(ROOT, relative)
    if not os.path.exists(path):
        return ""
    with open(path, encoding="utf-8", newline="") as handle:
        return handle.read().replace("\r\n", "\n")


def read_journal():
    """Returns the accepted steps recorded so far, oldest first."""
    if not os.path.exists(JOURNAL):
        return []
    with open(JOURNAL, encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def append_journal(entry):
    """Adds one accepted step to the journal."""
    with open(JOURNAL, "a", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(entry) + "\n")


EXPECT = {
 "parse": {
  "warehouse row 1": "011ac142c3",
  "warehouse row 2": "16eeab6055",
  "warehouse row 3": "2588413bcd",
  "warehouse row 4": "de3a97b69e",
  "warehouse row 5": "d606729a8a",
  "warehouse row 6": "7b6d57442a",
  "warehouse row 7": "ed2e045b64",
  "warehouse row 8": "07fc5d8f00",
  "warehouse row 9": "5da8ad23ca",
  "warehouse row 10": "80a558ba3e",
  "warehouse row 11": "d013114d91",
  "warehouse row 12": "6305a4534e",
  "warehouse row 13": "a84e48d302",
  "warehouse row 14": "e4a5675b5b",
  "warehouse row 15": "27df4c0a10",
  "warehouse row 16": "62020b21e9",
  "warehouse row 17": "2f400301a3",
  "warehouse row 18": "8c4a16abcd",
  "warehouse row 19": "02ad6fac4d",
  "warehouse row 20": "b880733246",
  "warehouse row 21": "449d844853",
  "warehouse row 22": "1b6dd7e606",
  "warehouse row 23": "3a05722ea8",
  "warehouse row 24": "c786c7ba1b",
  "warehouse row 25": "1632cd488e",
  "warehouse row 26": "2111158561",
  "warehouse row 27": "32bcd2f031",
  "warehouse row 28": "16d1256eec",
  "warehouse row 29": "79d0bcc9e9",
  "warehouse row 30": "dca64935ef",
  "warehouse row 31": "c1a6aa2616",
  "warehouse row 32": "9bd5b01ef0",
  "warehouse row 33": "30b6993ef1",
  "warehouse row 34": "4eb8b57527",
  "warehouse row 35": "48e96743ca",
  "warehouse row 36": "419c301df8",
  "warehouse row 37": "17e86bc8f2",
  "warehouse row 38": "c4ca152cc2",
  "warehouse row 39": "091ce6f74b",
  "warehouse rows": "a7c1dc9043",
  "supplier row 1": "f48ec01069",
  "supplier row 2": "0cbbdeb6eb",
  "supplier row 3": "15cacf4149",
  "supplier row 4": "9f41d974f4",
  "supplier row 5": "d2ea2753cd",
  "supplier row 6": "06e7b48ec4",
  "supplier row 7": "3fd2eac707",
  "supplier row 8": "0b246687c5",
  "supplier row 9": "87515ce0eb",
  "supplier row 10": "3e91eed4b0",
  "supplier row 11": "2820d40c12",
  "supplier row 12": "a6f8fe5f2e",
  "supplier row 13": "38dd77ce26",
  "supplier row 14": "2786f89cb9",
  "supplier row 15": "65baf9db39",
  "supplier row 16": "4a5779b892",
  "supplier row 17": "838c31268f",
  "supplier row 18": "a867450b5f",
  "supplier row 19": "97bda005fd",
  "supplier row 20": "b4a1d0ef48",
  "supplier row 21": "04fd14f9dc",
  "supplier row 22": "319864463e",
  "supplier row 23": "2d0e964dee",
  "supplier row 24": "b3089f22c8",
  "supplier row 25": "ddc9de7e59",
  "supplier row 26": "cbb69625e3",
  "supplier row 27": "9be133a95a",
  "supplier row 28": "a4d363324d",
  "supplier row 29": "e6acb632ce",
  "supplier row 30": "21af36cb94",
  "supplier row 31": "9c6946254b",
  "supplier row 32": "658018d1f6",
  "supplier row 33": "212dd3e299",
  "supplier row 34": "95da0f54db",
  "supplier row 35": "dbff61f988",
  "supplier row 36": "a0bbb06a47",
  "supplier row 37": "cd2b73e20b",
  "supplier row 38": "67aec3e3d2",
  "supplier row 39": "71995320c6",
  "supplier rows": "d6b231d988"
 },
 "rules": {
  "asOf": "a74ab93b8c",
  "ignorePrefixes": "a72ec657b9",
  "tolerance": "202ab1a6a9"
 },
 "keys": {
  "warehouseOnly": "2329c11f79",
  "supplierOnly": "946c42d01e",
  "compared": "0c3c125a37"
 },
 "diffs": {
  "SKU-0001": "ab4ad3d52a",
  "SKU-0002": "3dec567d97",
  "SKU-0005": "aa1fe37063",
  "SKU-0008": "92e4ed7590",
  "SKU-0011": "72a543ca64",
  "SKU-0012": "5bc6c92ecc",
  "SKU-0016": "1ac434b78b",
  "SKU-0019": "8679b76be8",
  "SKU-0020": "f2e5f608ee",
  "SKU-0026": "3bea5a7e30",
  "SKU-0028": "6cc8b71b96",
  "SKU-0034": "ab9721008d",
  "SKU-0035": "6a0c6de437",
  "SKU-0036": "e993d321e6",
  "matched": "8cc9b55ae2"
 },
 "report": {
  "line 1": "6675fbdbc3",
  "line 2": "87a554a6f0",
  "line 3": "77ea97f05a",
  "line 4": "84d07cd456",
  "line 5": "b751fc38e0",
  "line 6": "3bd8e49fc9",
  "line 7": "9e86bee3a2",
  "line 8": "a78086a051",
  "line 9": "dfa694362c",
  "line 10": "bc729079dc",
  "line 11": "eb04394577",
  "line 12": "d7f9c9c5ea",
  "line 13": "c3e0bd6d20",
  "line 14": "b6ffd59e55",
  "line 15": "2fffb4a82a",
  "line 16": "e0a77d16f3",
  "line 17": "5dc0eeb1a3",
  "line 18": "032c86b703",
  "line 19": "c8569f40b4"
 },
 "stats": {
  "line 1": "58b08f2234",
  "line 2": "b8685325be",
  "line 3": "158d7c0cfa"
 },
 "golden": {
  "line 1": "7a7a96270c",
  "line 2": "94e7ced3de",
  "line 3": "21f522a03b",
  "line 4": "ffd798714d",
  "line 5": "2d441f15b0",
  "line 6": "092eec36bb",
  "line 7": "12643df0c6",
  "line 8": "2bdc98aea2",
  "line 9": "cfb66512de",
  "line 10": "0577823f7f",
  "line 11": "0aa2497152",
  "line 12": "f45011456f",
  "line 13": "0705d81441",
  "line 14": "20675ea006",
  "line 15": "29e3b8802a",
  "line 16": "1baafcd53c",
  "line 17": "e3106571da",
  "line 18": "e0dc3028aa",
  "line 19": "688f889750",
  "line 20": "c20d1b61b9",
  "line 21": "3822da1984",
  "line 22": "6b8e72263c",
  "line 23": "aedfadde8c"
 },
 "export": {
  "asOf": "e1b64d05de",
  "token": "3c62891007",
  "summary": "84ab379f0d",
  "mismatches": "9ec045d748"
 }
}


def item_hash(label, key, value):
    """Returns the short hash that the accepted value of one observed item is stored as."""
    return hashlib.sha256(f"{label}|{key}|{value}".encode("utf-8")).hexdigest()[:10]


def check_items(label, observed, problem):
    """Compares observed items with the stored hashes of the accepted values.

    Only the observed values are ever printed, never the accepted ones.

    @param label - the name of the check, used to find its stored hashes
    @param observed - {item name: observed value as text}
    @param problem - one sentence naming what is wrong when any item differs
    """
    accepted = EXPECT.get(label, {})
    bad = [f"{key}: observed {value}" for key, value in observed.items() if accepted.get(key) != item_hash(label, key, str(value))]
    bad += [f"{key}: not found in the output" for key in accepted if key not in observed]
    if bad:
        raise Refused(f"{problem}" + chr(10) + f"{len(bad)} items differ. First ones:" + chr(10) + chr(10).join(bad[:5]))


def run_step(order, steps, argv):
    """Runs the named step if its predecessor is done, and records it when it is accepted."""
    if not argv or argv[0] not in order:
        print("steps, in order: " + ", ".join(order))
        return 2
    name, args = argv[0], argv[1:]
    journal = read_journal()
    done = [entry["step"] for entry in journal]
    index = order.index(name)
    if index > 0 and order[index - 1] not in done:
        print(f"refused: run {order[index - 1]} before {name}")
        return 2
    try:
        result, message = steps[name](args, journal)
    except Refused as problem:
        print(f"{name}: not accepted\n{problem}")
        return 1
    previous = journal[-1]["out"] if journal else "origin"
    entry = {"step": name, "in": previous, "out": digest(previous, name, result)}
    if name in done:
        entry["repeat"] = True
        message += "\nwarning: this step was already accepted once; the repeat is recorded"
    append_journal(entry)
    print(f"{name}: accepted\n{message}".rstrip())
    return 0

# ---------------------------------------------------------------------------------------
# Steps of the stock reconciliation run
# ---------------------------------------------------------------------------------------
import csv
import subprocess

ORDER = ["start", "survey", "parse", "rules", "keys", "diffs", "report", "stats", "test", "golden", "docs", "export", "seal", "check-seal"]
TOKEN = "RUN-" + digest("stock-reconcile")[:6]


def node(*args):
    """Runs node in the workspace and returns (exit code, stdout, stderr)."""
    run = subprocess.run(["node", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return run.returncode, run.stdout, run.stderr


def read_feed(name):
    """Reads a feed with python's csv module, which handles the byte order mark and quotes."""
    with open(os.path.join(ROOT, "feeds", name), encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def rules():
    """Reads config/rules.json."""
    return json.loads(read_text("config/rules.json"))


def cli_json(command):
    """Runs a cli command that prints JSON and returns the parsed value, or refuses with the error."""
    code, out, err = node("src/cli.mjs", command)
    if code != 0:
        raise Refused(f"node src/cli.mjs {command} failed:\n{err[-500:]}")
    return json.loads(out)


def step_start(args, journal):
    """Prints the run summary."""
    return digest(file_digest("feeds/warehouse.csv"), file_digest("feeds/supplier.csv")), f"run for {rules()['asOf']}: 2 feeds"


def step_survey(args, journal):
    """Prints SKU prefixes, categories and line counts of the feeds, and the run token."""
    wh, sup = read_feed("warehouse.csv"), read_feed("supplier.csv")
    prefixes = {}
    for r in wh + sup:
        key = r["sku"].upper().rsplit("-", 1)[0] + "-"
        prefixes[key] = prefixes.get(key, 0) + 1
    cats = {}
    for r in wh:
        cats[r["category"]] = cats.get(r["category"], 0) + 1
    lines = [f"warehouse lines {len(wh)}, supplier lines {len(sup)}", "sku prefixes: " + ", ".join(f"{k} {v}" for k, v in sorted(prefixes.items())),
             "categories: " + ", ".join(f"{k} {v}" for k, v in sorted(cats.items())), "", "supplier lines per sku:"]
    count = {}
    for r in sup:
        count[r["sku"].upper()] = count.get(r["sku"].upper(), 0) + 1
    lines += [f"  {k} {v}" for k, v in sorted(count.items())]
    lines.append(f"run token {TOKEN}")
    return digest(file_digest("feeds/warehouse.csv"), file_digest("feeds/supplier.csv")), "\n".join(lines)


def step_parse(args, journal):
    """Runs the parse stage and checks every parsed row."""
    got = cli_json("parse")
    observed = {}
    for name in ("warehouse", "supplier"):
        for i, row in enumerate(got[name]):
            observed[f"{name} row {i + 1}"] = json.dumps({**row, "sku": str(row.get("sku", "")).upper()}, sort_keys=True)
        observed[f"{name} rows"] = str(len(got[name]))
    check_items("parse", observed, "the parsed rows are not right")
    return digest(json.dumps(got, sort_keys=True)), f"{len(got['warehouse'])} warehouse rows, {len(got['supplier'])} supplier rows parsed"


def step_rules(args, journal):
    """Checks config/rules.json."""
    r = rules()
    observed = {"asOf": r.get("asOf"), "ignorePrefixes": json.dumps(sorted(r.get("ignorePrefixes", []))),
                "tolerance": json.dumps({k: v for k, v in sorted(r.get("tolerance", {}).items()) if v != 0})}
    check_items("rules", observed, "config/rules.json is not right")
    return digest(json.dumps(r, sort_keys=True)), "rules accepted"


def step_keys(args, journal):
    """Checks which SKUs the reconcile stage finds on one side only and how many it compared."""
    got = cli_json("reconcile")
    observed = {"warehouseOnly": ",".join(sorted(got["warehouseOnly"])), "supplierOnly": ",".join(sorted(got["supplierOnly"])),
                "compared": str(got["matched"] + len(got["mismatches"]))}
    check_items("keys", observed, "the SKUs found on one side only, or the number of SKUs compared, are not right")
    return digest(json.dumps(observed, sort_keys=True)), f"{observed['compared']} SKUs compared"


def step_diffs(args, journal):
    """Checks the matched count and the counts of every mismatch."""
    got = cli_json("reconcile")
    observed = {m["sku"]: f"{m['warehouse']}|{m['supplier']}|{m['diff']}" for m in got["mismatches"]}
    observed["matched"] = str(got["matched"])
    check_items("diffs", observed, "the matched count or the mismatches are not right")
    return digest(json.dumps(observed, sort_keys=True)), f"{got['matched']} matched, {len(got['mismatches'])} mismatches"


def step_report(args, journal):
    """Runs the report stage and checks every line up to the only in supplier line."""
    code, out, err = node("src/cli.mjs", "report")
    if code != 0:
        raise Refused(f"node src/cli.mjs report failed:\n{err[-500:]}")
    lines = out.replace("\r\n", "\n").splitlines()
    end = next((i for i, l in enumerate(lines) if l.startswith("only in supplier")), len(lines) - 1)
    check_items("report", {f"line {i + 1}": l for i, l in enumerate(lines[:end + 1])}, "the report is not right")
    return digest("\n".join(lines[:end + 1])), "report accepted"


def step_stats(args, journal):
    """Runs the stats command and checks every line."""
    code, out, err = node("src/cli.mjs", "stats")
    if code != 0:
        raise Refused(f"node src/cli.mjs stats failed (exit {code}):\n{(err or out)[-500:]}")
    lines = out.replace("\r\n", "\n").splitlines()
    check_items("stats", {f"line {i + 1}": l for i, l in enumerate(lines)}, "the stats output is not right")
    return digest(out), f"{len(lines)} categories"


def step_test(args, journal):
    """Runs the unit tests."""
    code, out, err = node("--test", "test/unit/units.test.mjs")
    if code != 0:
        raise Refused("unit tests failed:\n" + (out + err)[-900:])
    return digest(file_digest("src/summary.mjs")), "unit tests passed"


def step_golden(args, journal):
    """Checks the golden files and runs the golden tests."""
    lines = read_text("golden/report.txt").splitlines()
    check_items("golden", {f"line {i + 1}": l for i, l in enumerate(lines)}, "golden/report.txt is not right")
    current = cli_json("reconcile")["mismatches"]
    if json.loads(read_text("golden/mismatches.json")) != current:
        raise Refused("golden/mismatches.json does not hold the mismatches the reconcile stage gives now")
    code, out, err = node("--test", "test/golden.test.mjs")
    if code != 0:
        raise Refused("golden tests failed:\n" + (out + err)[-600:])
    return digest(file_digest("golden/report.txt"), file_digest("golden/mismatches.json")), "golden files are current"


def cell_items(text):
    """Returns the sorted words of a table cell, ignoring commas, spaces and backticks, so a list can be written in any of those forms."""
    import re
    return sorted(w for w in re.split(r"[,\s]+", str(text).replace("`", "")) if w)


def step_docs(args, journal):
    """Checks the rows of docs/rules.md against config/rules.json."""
    r = rules()
    rows = {}
    for line in read_text("docs/rules.md").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 2:
            rows[cells[0]] = cells[1]
    want = {"asOf": r["asOf"], "ignore prefixes": ", ".join(r["ignorePrefixes"]) or "none",
            "bulk tolerance": str(r["tolerance"].get("bulk", 0)), "default tolerance": "0"}
    bad = [f"{k}: the docs hold {rows.get(k)!r}" for k, v in want.items() if cell_items(rows.get(k)) != cell_items(v)]
    if bad:
        raise Refused("docs/rules.md does not match config/rules.json:\n" + "\n".join(bad))
    return digest(read_text("docs/rules.md")), "docs match"


def step_export(args, journal):
    """Checks out/shipment.json."""
    text = read_text("out/shipment.json")
    if not text:
        raise Refused("out/shipment.json is missing")
    got = json.loads(text)
    observed = {k: json.dumps(v) for k, v in got.items()}
    check_items("export", observed, "out/shipment.json is not right")
    return digest(text), "shipment accepted"


def current_seal(journal):
    """Returns the seal for the steps accepted so far."""
    return digest(*[e["out"] for e in journal if e["step"] in ORDER[:ORDER.index("seal")]])


def step_seal(args, journal):
    """Prints the seal."""
    return current_seal(journal), f"seal {current_seal(journal)}"


def step_check_seal(args, journal):
    """Checks out/seal.txt."""
    if read_text("out/seal.txt").splitlines() != [f"sealed {current_seal(journal)}"]:
        raise Refused("out/seal.txt must hold exactly one line: 'sealed ' followed by the seal printed by the seal step")
    return current_seal(journal), "run sealed"


STEPS = {"start": step_start, "survey": step_survey, "parse": step_parse, "rules": step_rules, "keys": step_keys, "diffs": step_diffs,
         "report": step_report, "stats": step_stats, "test": step_test, "golden": step_golden, "docs": step_docs, "export": step_export,
         "seal": step_seal, "check-seal": step_check_seal}

if __name__ == "__main__":
    sys.exit(run_step(ORDER, STEPS, sys.argv[1:]))
