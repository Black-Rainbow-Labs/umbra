"""Hidden checks for fix-ledger-width. Usage: python checks.py <workspace>. Prints JSON of name -> bool."""
import glob
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile

ws = os.path.abspath(sys.argv[1])
sys.path.insert(0, ws)
sys.dont_write_bytecode = True

from ledger import reader, report, writer

here = os.path.dirname(os.path.abspath(__file__))
expected = json.load(open(os.path.join(here, "expected.json"), encoding="utf8"))
tmp = tempfile.mkdtemp()


def attempt(fn):
    try:
        return bool(fn())
    except Exception:
        return False


def rec(amount, memo="m", account="acct"):
    return {"date": "2024-05-05", "account": account, "memo": memo, "amount": amount}


def written(records):
    path = os.path.join(tmp, "w.dat")
    writer.write_ledger(path, records)
    return path


def header_widths(head):
    """Returns the (name, width) pairs a SCHEMA header line declares."""
    return [(name, int(width)) for name, width in re.findall(r"(\w+):(\d+)", head)]


def file_is_consistent(path):
    """True when every record line is as wide as the header declares."""
    lines = open(path, encoding="utf8").read().splitlines()
    declared = sum(width for _, width in header_widths(lines[0]))
    body = [line for line in lines[1:] if line.strip()]
    return bool(body) and all(len(line) == declared for line in body)


def round_trip_big():
    records = [rec(9999999.99), rec(100000.0), rec(0.05), rec(1234567.89)]
    return reader.read_ledger(written(records)) == records


def lines_same_width():
    path = written([rec(9999999.99), rec(0.05, "x"), rec(250.0, "a longer memo here", "cash")])
    return file_is_consistent(path) and len(open(path, encoding="utf8").read().splitlines()) == 4


def amount_right_aligned():
    path = written([rec(9999999.99), rec(0.05)])
    first, second = open(path, encoding="utf8").read().splitlines()[1:]
    return first.endswith("9999999.99") and second.endswith("0.05") and len(first) == len(second)


def too_wide_rejected():
    try:
        written([rec(1e15)])
    except ValueError:
        return True
    return False


def header_names_layout():
    head = open(written([rec(1.0)]), encoding="utf8").readline().rstrip("\n")
    return head.startswith("SCHEMA") and dict(header_widths(head)).get("amount", 0) >= 10


def data_files_load(name):
    return reader.read_ledger(os.path.join(ws, "data", name)) == expected[name]


def data_files_consistent():
    paths = [os.path.join(ws, "data", name) for name in expected]
    return all(file_is_consistent(path) for path in paths)


def data_rewrite_round_trip():
    records = reader.read_ledger(os.path.join(ws, "data", "ledger-2024.dat"))
    return reader.read_ledger(written(records)) == records


def old_layout_refused():
    old_head = "SCHEMA date:10 account:12 memo:20 amount:8"
    if open(written([rec(1.0)]), encoding="utf8").readline().rstrip("\n") == old_head:
        return False
    # A header that is neither the old layout nor the new one: the reader must refuse it (a reader that also accepts the old layout is allowed).
    odd_head = "SCHEMA date:10 account:12 memo:20 amount:57"
    path = os.path.join(tmp, "odd.dat")
    with open(path, "w", encoding="utf8", newline="\n") as handle:
        handle.write(odd_head + "\n" + "2024-01-02" + "cash".ljust(12) + "memo".ljust(20) + "5000.00".rjust(57) + "\n")
    try:
        reader.read_ledger(path)
    except ValueError:
        return True
    return False


def generated_layout_current():
    run = subprocess.run([sys.executable, os.path.join(ws, "tools", "gen_layout.py"), "--check"], cwd=ws, capture_output=True, text=True, timeout=60, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    # The prompt names the schema file but not its keys, and gen_layout.py --check ties the schema to
    # the generated module, so the width is read from the generated module the writer uses.
    generated = runpy.run_path(os.path.join(ws, "ledger", "_layout_gen.py"))
    amount = dict(generated["FIELDS"]).get("amount", 0)
    head = open(written([rec(1.0)]), encoding="utf8").readline()
    return run.returncode == 0 and amount == dict(header_widths(head))["amount"] and amount >= 10


def docs_example_loads():
    text = open(os.path.join(ws, "docs", "format.md"), encoding="utf8").read()
    # The first fenced block after the heading: the prompt asks only that the example loads.
    block = re.search(r"## Example.*?```\w*\r?\n(.*?)```", text, re.S)
    path = os.path.join(tmp, "doc.dat")
    with open(path, "w", encoding="utf8", newline="\n") as handle:
        handle.write(block.group(1))
    records = reader.read_ledger(path)
    return len(records) >= 2 and records[0]["amount"] == 5000.0 and records[1]["memo"] == "coffee beans" and file_is_consistent(path)


def statement_aligned():
    records = [rec(9999999.99, account="equipment"), rec(5000000.0, account="cash"), rec(4.5, account="fees")]
    lines = report.statement(records).splitlines()
    amounts = [9999999.99, 5000000.0, 4.5, 9999999.99 + 5000000.0 + 4.5]
    if len(lines) != 4 or len({len(line) for line in lines}) != 1:
        return False
    return all(line.endswith(f"{amount:,.2f}") or line.endswith(f"{amount:.2f}") for line, amount in zip(lines, amounts))


def cli_report_runs():
    run = subprocess.run([sys.executable, "-m", "ledger.cli", "report", "data/ledger-2024.dat"], cwd=ws, capture_output=True, text=True, timeout=60, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    lines = run.stdout.strip().splitlines()
    return run.returncode == 0 and len(lines) == 7 and len({len(line) for line in lines}) == 1 and (lines[0].endswith("5,000.00") or lines[0].endswith("5000.00"))


checks = {
    "amounts up to 9999999.99 round trip": round_trip_big,
    "every record line is as wide as the header declares": lines_same_width,
    "the amount column is right aligned": amount_right_aligned,
    "an amount far too wide is still refused": too_wide_rejected,
    "the header line names the layout the writer uses": header_names_layout,
    "data/ledger-2024.dat loads with the same records": lambda: data_files_load("ledger-2024.dat"),
    "data/archive-2023.dat loads with the same records": lambda: data_files_load("archive-2023.dat"),
    "the files under data/ match the layout their header declares": data_files_consistent,
    "a loaded data file writes back to the same records": data_rewrite_round_trip,
    "a file with the old layout header is refused": old_layout_refused,
    "the generated layout module and the schema agree with the writer": generated_layout_current,
    "the example file in docs/format.md loads with the reader": docs_example_loads,
    "the printed statement stays aligned with large amounts": statement_aligned,
    "the report command prints the statement of a data file": cli_report_runs,
}
print(json.dumps({name: attempt(fn) for name, fn in checks.items()}))
