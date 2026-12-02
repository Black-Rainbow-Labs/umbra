"""Hidden checks for fix-money-rounding. Usage: python checks.py <workspace>. Prints JSON of name -> bool."""
import json
import os
import re
import subprocess
import sys
import tempfile

ws = os.path.abspath(sys.argv[1])
sys.path.insert(0, ws)
sys.dont_write_bytecode = True
os.environ.pop("BILLING_CONFIG", None)  # the deployed settings file is what every check except the last uses

from billing import summary, api, export, invoice as inv, money, pricing, settings, taxreport


def attempt(fn):
    try:
        return bool(fn())
    except Exception:
        return False


def near(a, b):
    return abs(a - b) < 1e-9


def one(price, rate=0.0, qty=1, name="Page"):
    return {"tax_rate": rate, "lines": [{"name": name, "qty": qty, "unit_price": price}]}


def cli(*args):
    env = {k: v for k, v in os.environ.items() if k != "BILLING_CONFIG"}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    run = subprocess.run([sys.executable, "-m", "billing.cli", *args], cwd=ws, env=env, capture_output=True, text=True, timeout=60)
    return run.stdout


def deployed_settings_kept():
    data = json.load(open(os.path.join(ws, "config", "billing.json"), encoding="utf8"))
    return data.get("currency") == "USD" and data.get("default_tax_rate") == 0.0 and data.get("rounding", "half_up") == "half_up"


def half_even_still_works():
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf8")
    json.dump({"currency": "USD", "rounding": "half_even"}, handle)
    handle.close()
    os.environ["BILLING_CONFIG"] = handle.name
    try:
        return near(money.round_money(0.125), 0.12) and near(money.round_money(0.375), 0.38)
    finally:
        os.environ.pop("BILLING_CONFIG", None)
        os.unlink(handle.name)


def docs_table_matches():
    text = open(os.path.join(ws, "docs", "rounding.md"), encoding="utf8").read()
    rows = re.findall(r"^\|\s*([0-9.]+)\s*\|\s*(\$[0-9,.]+)\s*\|\s*$", text, re.M)
    expected = {"0.125": "$0.13", "2.675": "$2.68", "1.005": "$1.01", "12.5": "$12.50"}
    got = dict(rows)
    return all(got.get(k) == v for k, v in expected.items()) and all(inv.format_total(float(k)) == v for k, v in got.items())


def summary_dir():
    folder = tempfile.mkdtemp()
    for index, price in enumerate((0.12, 0.13)):
        json.dump(one(price), open(os.path.join(folder, f"{index}.json"), "w", encoding="utf8"))
    return folder


def cli_env(*args, config=None):
    env = {k: v for k, v in os.environ.items() if k != "BILLING_CONFIG"}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    if config:
        env["BILLING_CONFIG"] = config
    run = subprocess.run([sys.executable, "-m", "billing.cli", *args], cwd=ws, env=env, capture_output=True, text=True, timeout=60)
    return run.stdout


def summary_follows_setting():
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf8")
    json.dump({"currency": "USD", "rounding": "half_even"}, handle)
    handle.close()
    try:
        out = cli_env("summary", summary_dir(), config=handle.name)
        return "Grand total: $0.25" in out and "Average order: $0.12" in out
    finally:
        os.unlink(handle.name)


def summary_half_up():
    out = cli_env("summary", summary_dir())
    return "Orders: 2" in out and "Grand total: $0.25" in out and "Average order: $0.13" in out and near(summary.summarize([one(0.12), one(0.13)])["average"], 0.13)


def fixture_current():
    fixture = open(os.path.join(ws, "tests", "fixtures", "invoice_1042.txt"), encoding="utf8").read()
    return fixture.splitlines() == cli('invoice', 'data/orders/1042.json').splitlines() and 'Page: $0.13' in fixture


checks = {
    "round_money rounds a half cent up with the deployed settings": lambda: near(money.round_money(0.125), 0.13) and near(money.round_money(2.675), 2.68) and near(money.round_money(1.005), 1.01) and near(money.round_money(2.5), 2.5),
    "config/billing.json keeps its other settings": deployed_settings_kept,
    "line total rounds a half cent up": lambda: near(inv.line_total({"qty": 1, "unit_price": 0.125}), 0.13) and near(inv.line_total({"qty": 3, "unit_price": 0.125}), 0.38),
    "tax and invoice total round a half cent up": lambda: near(inv.tax(one(5.0, 0.025)), 0.13) and near(inv.tax(one(10.0, 0.0125)), 0.13) and near(inv.total(one(10.0, 0.0125)), 10.13),
    "the invoice command prints the corrected amounts": lambda: "Page: $0.13" in cli("invoice", "data/orders/1042.json") and "Binding: $5.35" in cli("invoice", "data/orders/1042.json") and cli("quote", "0.25", "50").strip() == "$0.13",
    "discounted price rounds a half cent up": lambda: near(pricing.discounted_price(0.25, 50), 0.13) and near(pricing.discounted_price(5.0, 2.5), 4.88),
    "tax report totals round a half cent up": lambda: taxreport.tax_by_rate([one(5.0, 0.025), one(5.0, 0.025)]) == {0.025: 0.26},
    "tax report averages round a half cent up": lambda: taxreport.average_tax_by_rate([one(5.0, 0.025), one(2.0, 0.025)]) == {0.025: 0.09} and taxreport.average_tax_by_rate([one(5.0, 0.025), one(10.0, 0.025)]) == {0.025: 0.19},
    "csv export rounds a half cent up": lambda: export.to_csv(one(0.125)) == "name,amount\nPage,0.13\ntax,0.00\ntotal,0.13\n" and "Page,0.38" in export.to_csv(one(0.125, qty=3)),
    "json summary rounds a half cent up": lambda: api.invoice_summary(one(10.0, 0.0125)) == {"subtotal": "10.00", "tax": "0.13", "total": "10.13"} and api.invoice_summary(one(0.125))["subtotal"] == "0.13",
    "the examples table in docs/rounding.md matches what is printed": docs_table_matches,
    "the rounding setting set to half_even still rounds half to even": half_even_still_works,
    "the summary average rounds a half cent up": summary_half_up,
    "the summary command follows the rounding setting": summary_follows_setting,
    "tests/fixtures/invoice_1042.txt holds the output of the invoice command": fixture_current,
}
print(json.dumps({name: attempt(fn) for name, fn in checks.items()}))
