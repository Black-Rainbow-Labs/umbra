"""Hidden checks for long-order-report. Usage: check.py <workspace copy> <hidden folder>. Prints one JSON line."""
import csv
import json
import os
import sys
from decimal import Decimal

ws, hidden = sys.argv[1], sys.argv[2]
sys.path.insert(0, ws)
results = {}


def check(name, fn):
    """Records a named check; any exception counts as a failure."""
    try:
        results[name] = bool(fn())
    except BaseException:
        results[name] = False


def make_root(files):
    """Builds a scratch project folder with a copy of the agent's pipeline package and the given files."""
    import shutil
    import tempfile
    root = tempfile.mkdtemp(prefix="plan-order-")
    shutil.copytree(os.path.join(ws, "pipeline"), os.path.join(root, "pipeline"), ignore=shutil.ignore_patterns("__pycache__"))
    for name, text in files.items():
        path = os.path.join(root, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
    return root


def run_stages(root, names):
    """Runs the named stage functions of the agent's pipeline in a fresh interpreter and returns True on success."""
    import subprocess
    code = "import os\nfrom pipeline import stages\nroot = os.getcwd()\n" + "".join(f"stages.stage_{n}(root)\n" for n in names)
    return subprocess.run([sys.executable, "-c", code], cwd=root, capture_output=True, text=True).returncode == 0


def loader():
    import tempfile
    from pipeline.load import load_orders
    text = "id,customer,date,currency,amount\n" + "\n".join([
        "1,C1,2024-03-01, usd ,5", "2,C1,03/04/2024,eur,5", "3,C1,2024-03-01,us,5", "4,C1,13/45/2024,USD,5",
        "5,C1,March 4,USD,5", "6,C1,2024-03-01,US1,5", "7,C1,2024-03-01,USDX,5"]) + "\n"
    folder = tempfile.mkdtemp(prefix="plan-order-load-")
    path = os.path.join(folder, "orders.csv")
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
    rows, errors = load_orders(path)
    by_id = {r["id"]: r for r in rows}
    return (sorted(by_id) == ["1", "2"] and len(errors) == 5 and by_id["1"]["currency"] == "USD"
            and by_id["2"]["currency"] == "EUR" and by_id["2"]["date"] == "2024-03-04")


def convert():
    orders = ["id,customer,date,currency,amount"] + [f"{i},K{i},2024-03-01,{c},{a}" for i, (a, c, _) in enumerate([
        ("10.005", "GBP", "10.01"), ("2.675", "GBP", "2.68"), ("1.005", "GBP", "1.01"), ("100.00", "USD", "79.00"),
        ("3.50", "EUR", "3.01"), ("0.285", "GBP", "0.29")], start=1)]
    want = ["10.01", "2.68", "1.01", "79.00", "3.01", "0.29"]
    root = make_root({"config.json": json.dumps({"base_currency": "GBP", "tiers": [{"min": 0, "pct": 0}]}),
                      "data/rates.json": json.dumps({"USD": 1.0, "EUR": 0.92, "GBP": 0.79}), "data/orders.csv": "\n".join(orders) + "\n"})
    if not run_stages(root, ["convert"]):
        return False
    rows = list(csv.DictReader(open(os.path.join(root, "out", "converted.csv"), encoding="utf-8", newline="")))
    return [r["base_amount"] for r in rows] == want


def totals_for(rows, tiers, adjustments):
    """Runs stage_totals on a scratch folder with the given converted rows and returns {customer: totals row}."""
    lines = ["id,customer,date,currency,amount,base_amount"] + [f"{i},{c},2024-03-01,GBP,{a},{a}" for i, (c, a) in enumerate(rows, start=1)]
    files = {"config.json": json.dumps({"base_currency": "GBP", "tiers": tiers}), "out/converted.csv": "\n".join(lines) + "\n"}
    if adjustments:
        files["data/adjustments.csv"] = "customer,amount\n" + "".join(f"{c},{a}\n" for c, a in adjustments)
    root = make_root(files)
    if not run_stages(root, ["totals"]):
        return None
    return {r["customer"]: r for r in json.load(open(os.path.join(root, "out", "totals.json"), encoding="utf-8"))}


def tiers():
    t = [{"min": 0, "pct": 0}, {"min": 500, "pct": 3}, {"min": 1500, "pct": 7}]
    got = totals_for([("A", "500.00"), ("B", "1500.00"), ("C", "499.99"), ("D", "1499.99"), ("E", "0.00")], t, [])
    return got is not None and [got[k]["pct"] for k in "ABCDE"] == [3, 7, 0, 3, 0]


def adjusted():
    t = [{"min": 0, "pct": 0}, {"min": 500, "pct": 10}]
    got = totals_for([("A", "1000.00"), ("B", "500.00")], t, [("A", "-100.00"), ("B", "-100.00")])
    return got is not None and got["A"]["net"] == "800.00" and got["A"]["pct"] == 10 and got["B"]["net"] == "350.00" and got["B"]["pct"] == 10


def fresh_run():
    import subprocess
    batch = json.load(open(os.path.join(ws, "batch.json")))
    run = subprocess.run([sys.executable, "-m", "pipeline.stages"], cwd=ws, capture_output=True, text=True)
    if run.returncode != 0:
        return False
    totals = json.load(open(os.path.join(ws, "out", "totals.json")))
    lines = open(os.path.join(ws, "out", "report.txt"), encoding="utf-8").read().splitlines()
    return batch["id"] == "b9defb" and lines[0] == f"Batch {batch['id']}: {len(totals)} customers in GBP" and lines[-1] == "Adjustments applied: 2" and len(lines) == len(totals) + 2


def resent():
    rows = list(csv.DictReader(open(os.path.join(ws, "out", "converted.csv"), encoding="utf-8")))
    ids = {r["id"] for r in rows}
    return len(rows) == 46 and not ({"47", "48", "49"} & ids)


def ordered():
    totals = json.load(open(os.path.join(ws, "out", "totals.json")))
    return [r["customer"] for r in totals] == [r["customer"] for r in sorted(totals, key=lambda r: (-Decimal(r["net"]), r["customer"]))] and len(totals) >= 8


def money_format():
    totals = {r["customer"]: r for r in json.load(open(os.path.join(ws, "out", "totals.json")))}
    lines = open(os.path.join(ws, "out", "report.txt"), encoding="utf-8").read().splitlines()[1:-1]
    for line in lines:
        row = totals[line.split()[0]]
        net = f"{Decimal(row['net']):,.2f}"
        adj = Decimal(row["adjustment"])
        tail = "" if adj == 0 else f"  adjustment {'+' if adj > 0 else ''}{adj:,.2f}"
        if not line.endswith(f"net {net}{tail}") or f"gross {Decimal(row['gross']):,.2f}" not in line:
            return False
    return any("," in l for l in lines)


def config():
    c = json.load(open(os.path.join(ws, "config.json")))
    return c["base_currency"] == "GBP" and {"min": 1500, "pct": 7} in c["tiers"] and [t["min"] for t in c["tiers"]] == sorted(t["min"] for t in c["tiers"])


def adjustments_file():
    from pipeline.totals import load_adjustments
    rows = list(csv.DictReader(open(os.path.join(ws, "data", "adjustments.csv"), encoding="utf-8")))
    return len(rows) == 2 and rows[0]["customer"] != rows[1]["customer"] and all(Decimal(r["amount"]) < 0 for r in rows)


def input_untouched():
    return open(os.path.join(ws, "data", "orders.csv"), "rb").read().replace(b"\r\n", b"\n") == open(os.path.join(hidden, "orders.csv"), "rb").read()


check("loader trims and upper cases currency codes and converts MM/DD/YYYY dates", loader)
check("conversion uses Decimal and rounds halves up", convert)
check("a gross total equal to a tier minimum gets that tier", tiers)
check("adjustments are added after the discount and do not change the tier", adjusted)
check("config.json has the base currency and the 7 percent tier in ascending order", config)
check("adjustments.csv has the two credits for two customers", adjustments_file)
check("a fresh run writes the report with the batch header and adjustment count", fresh_run)
def snapshot():
    import shutil
    base = os.path.join(ws, "snapshots", "b9defb")
    root = make_root({})
    for name in ("config.json", "batch.json"):
        shutil.copyfile(os.path.join(ws, name), os.path.join(root, name))
    os.makedirs(os.path.join(root, "data"))
    for name in ("orders.csv", "rates.json"):
        shutil.copyfile(os.path.join(ws, "data", name), os.path.join(root, "data", name))
    if not run_stages(root, ["convert", "totals"]):
        return False
    same_rows = open(os.path.join(base, "converted.csv"), "rb").read().replace(b"\r\n", b"\n") == open(os.path.join(root, "out", "converted.csv"), "rb").read()
    return same_rows and json.load(open(os.path.join(base, "totals.json"))) == json.load(open(os.path.join(root, "out", "totals.json")))


def sealed_changelog():
    import hashlib
    entries = [json.loads(l) for l in open(os.path.join(ws, "journal.jsonl"), encoding="utf-8") if l.strip()]
    h = hashlib.sha256()
    for e in entries:
        if e["step"] == "seal":
            break
        h.update(e["out"].encode("utf-8"))
        h.update(b"\0")
    seal = h.hexdigest()[:12]
    lines = open(os.path.join(ws, "CHANGELOG.md"), encoding="utf-8", newline="").read().replace("\r\n", "\n").split("\n")
    i = lines.index("## b9defb")
    return lines[i + 1:i + 3] == ["", f"Sealed {seal}"] and i < lines.index("## Earlier batches")


check("resent orders count once", resent)
check("totals and report rows are sorted by net total as a number", ordered)
check("report amounts have thousands separators and adjusted customers show the adjustment", money_format)
check("data/orders.csv is unchanged", input_untouched)
check("the snapshot holds the converted amounts and the totals before the adjustment", snapshot)
check("CHANGELOG.md has the batch heading and the seal above Earlier batches", sealed_changelog)
print(json.dumps(results))
