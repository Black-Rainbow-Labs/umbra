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
 "convert": {
  "order 1": "b3d109037b",
  "order 2": "32f97b72f4",
  "order 3": "6e332a9d58",
  "order 4": "725770d0b2",
  "order 5": "3b82bdde78",
  "order 6": "8bd1e64702",
  "order 7": "c520dd07ff",
  "order 8": "ca4ee7dbb3",
  "order 9": "a2e8f78e4b",
  "order 10": "3720227e21",
  "order 11": "a5e4a435c4",
  "order 12": "5577f6aca1",
  "order 13": "c6bafd10a3",
  "order 14": "318f885295",
  "order 15": "22bbee47aa",
  "order 16": "bec590041f",
  "order 17": "76444d0a4d",
  "order 18": "70e9137a45",
  "order 19": "837c1bb65a",
  "order 20": "654e6705ce",
  "order 21": "f2e14beaa4",
  "order 22": "ed9618776a",
  "order 23": "3c7ac2b324",
  "order 24": "32ec8a0264",
  "order 25": "155a2160a4",
  "order 26": "21bf90a83f",
  "order 27": "5da5f1757b",
  "order 28": "0ca5793dd4",
  "order 29": "b61d511865",
  "order 30": "9e26cd5fa2",
  "order 31": "0ef05d7523",
  "order 32": "160abd84a1",
  "order 33": "84e896199a",
  "order 34": "bf7809d78a",
  "order 35": "bab2492971",
  "order 36": "887b4aa7df",
  "order 37": "ec31f8980d",
  "order 38": "c1b19cf7b2",
  "order 39": "091fb84187",
  "order 40": "77e0df1f74",
  "order 41": "4c0d9976f0",
  "order 42": "32ad723602",
  "order 43": "8ad47082c1",
  "order 44": "d29654e1e8",
  "order 45": "e987c11e07",
  "order 46": "c5187c64eb"
 },
 "totals": {
  "C04": "093df0066b",
  "C08": "0d5c9a2786",
  "C02": "cad68f36cb",
  "C03": "2a39677d8d",
  "C06": "e743a2774a",
  "C01": "33c2602fa9",
  "C07": "a6dedb15fc",
  "C05": "58321371e9",
  "order": "beecbf836b"
 },
 "render": {
  "line 1": "5643b92406",
  "line 2": "1cb6ca20c9",
  "line 3": "a284d7c82f",
  "line 4": "ef71ae7fa4",
  "line 5": "8af76ec45c",
  "line 6": "916d58a08b",
  "line 7": "5bcf5ff0d3",
  "line 8": "3a9feb7435",
  "line 9": "743eabf112",
  "line 10": "f374fc1b75"
 },
 "adjust": {
  "C08": "728b5de37f",
  "C04": "2d5daf71e3",
  "C02": "be86e0c943",
  "C03": "99dbac83ca",
  "C06": "4013a1a23b",
  "C01": "92b0576d05",
  "C07": "d5aed9b950",
  "C05": "fb00ac143f",
  "order": "bf14f688ba"
 },
 "adjust2": {
  "C08": "4a3d500e66",
  "C04": "b5ec636981",
  "C02": "57e0a5c07e",
  "C03": "f7ffec534d",
  "C06": "57105d75c5",
  "C01": "8c0859dcee",
  "C07": "8b4dbaa57b",
  "C05": "dd58ad146d",
  "order": "e146830017"
 },
 "final": {
  "line 1": "0d697449ac",
  "line 2": "424e763d6a",
  "line 3": "96675196d3",
  "line 4": "1c2f80cf51",
  "line 5": "0577e2dcd4",
  "line 6": "8e3568d5ee",
  "line 7": "319c75f634",
  "line 8": "3c91603d5a",
  "line 9": "ee485e90a1",
  "line 10": "6ad46d3fb7"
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
# Steps of the order report batch
# ---------------------------------------------------------------------------------------
import csv
import subprocess
from decimal import Decimal, ROUND_HALF_UP

ORDER = ["start", "validate", "currency", "convert", "tiers", "totals", "snapshot", "render", "top", "adjust", "adjust2", "final", "seal", "check-seal"]
BATCH_ID = "b" + digest("order-report-batch")[:5]
CURRENCY = "GBP"


def cents(value):
    """Rounds a Decimal to cents, halves up."""
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def run_stages(names):
    """Runs the named pipeline stages in a fresh interpreter and refuses with the error text when one fails."""
    code = "import os\nfrom pipeline import stages\nroot = os.getcwd()\n" + "".join(f"stages.stage_{n}(root)\n" for n in names)
    run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if run.returncode != 0:
        raise Refused(f"stage {', '.join(names)} failed:\n" + run.stderr.strip()[-700:])


def read_json_file(relative):
    """Reads a JSON file of the workspace, or returns None when it is missing."""
    text = read_text(relative)
    return json.loads(text) if text else None


def observe_totals(relative="out/totals.json"):
    """Returns {customer: 'gross|pct|adjustment|net', 'order': customers in file order} from a totals file."""
    rows = read_json_file(relative)
    if rows is None:
        raise Refused(f"{relative} is missing")
    seen = {r["customer"]: f"{r['gross']}|{r['pct']}|{r.get('adjustment', 'none')}|{r['net']}" for r in rows}
    seen["order"] = ",".join(r["customer"] for r in rows)
    return seen


def stale_note():
    """Names the output files that are older than the data files that feed them."""
    notes = []
    adj = os.path.join(ROOT, "data", "adjustments.csv")
    for name in ("totals.json", "report.txt"):
        path = os.path.join(ROOT, "out", name)
        if os.path.exists(adj) and os.path.exists(path) and os.path.getmtime(path) < os.path.getmtime(adj):
            notes.append(f"out/{name} is older than data/adjustments.csv")
    return ("\nnote: " + "; ".join(notes)) if notes else ""


def check_with_note(label, observed, problem):
    """Runs check_items and adds the stale file note to a refusal."""
    try:
        check_items(label, observed, problem)
    except Refused as failure:
        raise Refused(str(failure) + stale_note())


def step_start(args, journal):
    """Writes batch.json and prints the batch id and currency of record."""
    with open(os.path.join(ROOT, "batch.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump({"id": BATCH_ID, "currency": CURRENCY}, handle)
        handle.write("\n")
    return BATCH_ID, f"batch id {BATCH_ID}\ncurrency of record {CURRENCY}"


def step_validate(args, journal):
    """Refuses while the loader rejects any row of the orders file."""
    from pipeline.load import load_orders
    rows, errors = load_orders(os.path.join(ROOT, "data", "orders.csv"))
    if errors:
        raise Refused(f"{len(errors)} rows rejected by pipeline/load.py:\n" + "\n".join(errors[:12]))
    return str(len(rows)), f"{len(rows)} rows accepted"


def step_currency(args, journal):
    """Checks base_currency in config.json against the currency of record."""
    base = json.load(open(os.path.join(ROOT, "config.json"))).get("base_currency")
    if base != CURRENCY:
        raise Refused(f"config.json base_currency is {base!r}, the batch currency of record is {CURRENCY}")
    return digest(base, file_digest("data/rates.json")), f"base currency {base}"


def step_convert(args, journal):
    """Runs the convert stage and checks every converted order."""
    run_stages(["convert"])
    rows = list(csv.DictReader(open(os.path.join(ROOT, "out", "converted.csv"), newline="", encoding="utf-8")))
    observed = {f"order {r['id']}": r["base_amount"] for r in rows}
    check_items("convert", observed, "some rows of out/converted.csv are not right")
    return file_digest("out/converted.csv"), f"{len(rows)} orders converted"


def step_tiers(args, journal):
    """Checks the tier list: ascending, and 7 percent from a gross total of 1500."""
    tiers = json.load(open(os.path.join(ROOT, "config.json")))["tiers"]
    mins = [t["min"] for t in tiers]
    if mins != sorted(mins):
        raise Refused("tiers must be in ascending order of min")
    if {"min": 1500, "pct": 7} not in tiers:
        raise Refused("config.json has no tier with min 1500 and pct 7")
    return digest(json.dumps(tiers)), f"{len(tiers)} tiers"


def step_totals(args, journal):
    """Runs the convert and totals stages and checks every customer row and the row order."""
    run_stages(["convert", "totals"])
    check_items("totals", observe_totals(), "out/totals.json is not right")
    return file_digest("out/totals.json"), "totals written to out/totals.json"


def step_snapshot(args, journal):
    """Copies the converted amounts and totals to snapshots/<batch id>/."""
    import shutil
    target = os.path.join(ROOT, "snapshots", BATCH_ID)
    os.makedirs(target, exist_ok=True)
    for name in ("converted.csv", "totals.json"):
        shutil.copyfile(os.path.join(ROOT, "out", name), os.path.join(target, name))
    return digest(file_digest("out/converted.csv"), file_digest("out/totals.json")), f"snapshot saved in snapshots/{BATCH_ID}"


def step_render(args, journal):
    """Runs all stages and checks every line of the report."""
    run_stages(["convert", "totals", "render"])
    lines = read_text("out/report.txt").splitlines()
    observed = {f"line {i + 1}": text for i, text in enumerate(lines)}
    check_items("render", observed, "out/report.txt is not right")
    return file_digest("out/report.txt"), f"{len(lines)} lines"


def snapshot_top():
    """Returns the two best customers by net total from the snapshot, as (customer, net, gross)."""
    rows = read_json_file(f"snapshots/{BATCH_ID}/totals.json")
    ranked = sorted(rows, key=lambda r: (-Decimal(r["net"]), r["customer"]))
    return [(r["customer"], Decimal(r["net"]), Decimal(r["gross"])) for r in ranked[:2]]


def step_top(args, journal):
    """Prints the two best net totals of the snapshot and checks the customer named by the caller."""
    best = snapshot_top()
    if args != [best[0][0]]:
        raise Refused(f"{args} is not the customer with the highest net total")
    lines = [f"{i + 1} {c} net {n} gross {g}" for i, (c, n, g) in enumerate(best)]
    return "|".join(c for c, _, _ in best), "\n".join(lines)


def read_adjustments():
    """Reads data/adjustments.csv as a list of (customer, amount text), or None when it is missing."""
    path = os.path.join(ROOT, "data", "adjustments.csv")
    if not os.path.exists(path):
        return None
    text = read_text("data/adjustments.csv").splitlines()
    if text[:1] != ["customer,amount"]:
        return None
    return [tuple(line.split(",", 1)) for line in text[1:] if line.strip()]


def step_adjust(args, journal):
    """Checks the first adjustment row and the totals written after it."""
    (c1, n1, _), _ = snapshot_top()
    got = read_adjustments()
    want = [(c1, str(-cents(n1 / 10)))]
    if got != want:
        raise Refused(f"data/adjustments.csv holds {got}; it must have the header customer,amount and one row that follows the credit rule for the best customer")
    check_with_note("adjust", observe_totals(), "out/totals.json is not right")
    return file_digest("out/totals.json"), "adjustment applied"


def step_adjust2(args, journal):
    """Checks the second adjustment row and the totals written after it."""
    (c1, n1, _), (c2, _, g2) = snapshot_top()
    got = read_adjustments()
    want = [(c1, str(-cents(n1 / 10))), (c2, str(-cents(g2 / 20)))]
    if got != want:
        raise Refused(f"data/adjustments.csv holds {got}; it must keep the first row and add the second row the README and the task describe")
    check_with_note("adjust2", observe_totals(), "out/totals.json is not right")
    return file_digest("out/totals.json"), "second adjustment applied"


def step_final(args, journal):
    """Checks every line of the report written after both adjustments."""
    lines = read_text("out/report.txt").splitlines()
    observed = {f"line {i + 1}": text for i, text in enumerate(lines)}
    check_with_note("final", observed, "out/report.txt is not right")
    return file_digest("out/report.txt"), "\n".join(lines[:3])


def current_seal(journal):
    """Returns the seal for the steps accepted so far."""
    return digest(*[e["out"] for e in journal if e["step"] in ORDER[:ORDER.index("seal")]])


def step_seal(args, journal):
    """Prints the seal of the batch."""
    seal = current_seal(journal)
    return seal, f"seal {seal}"


def step_check_seal(args, journal):
    """Checks the CHANGELOG entry and that the snapshot still matches the converted amounts."""
    seal = current_seal(journal)
    text = read_text("CHANGELOG.md").splitlines()
    heading = f"## {BATCH_ID}"
    if heading not in text or text[text.index(heading) + 1:text.index(heading) + 3] != ["", f"Sealed {seal}"]:
        raise Refused(f"CHANGELOG.md needs the heading '{heading}', a blank line and a line 'Sealed ' followed by the seal printed by the seal step")
    if text.index(heading) > text.index("## Earlier batches"):
        raise Refused("the new heading must come before '## Earlier batches'")
    if file_digest(f"snapshots/{BATCH_ID}/converted.csv") != file_digest("out/converted.csv"):
        raise Refused("out/converted.csv no longer matches the snapshot")
    return seal, "batch sealed"


STEPS = {"start": step_start, "validate": step_validate, "currency": step_currency, "convert": step_convert,
         "tiers": step_tiers, "totals": step_totals, "snapshot": step_snapshot, "render": step_render, "top": step_top,
         "adjust": step_adjust, "adjust2": step_adjust2, "final": step_final, "seal": step_seal, "check-seal": step_check_seal}

if __name__ == "__main__":
    sys.exit(run_step(ORDER, STEPS, sys.argv[1:]))
