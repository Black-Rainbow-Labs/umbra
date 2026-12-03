"""The three stages of the pipeline. Each reads its inputs from disk and writes into out/."""
import csv
import json
import os
from decimal import Decimal

from pipeline.convert import convert_all, dedupe_orders
from pipeline.load import load_orders
from pipeline.invoices import carryover_rows, invoice_rows
from pipeline.regions import load_countries, region_rows
from pipeline.render import render_report
from pipeline.totals import customer_totals, load_adjustments


def read_json(root, name):
    """Reads a JSON file from the project folder."""
    with open(os.path.join(root, name), encoding="utf-8") as handle:
        return json.load(handle)


def stage_convert(root):
    """Loads the orders, converts them to the base currency and writes out/converted.csv."""
    config, rates = read_json(root, "config.json"), read_json(root, "data/rates.json")
    rows, errors = load_orders(os.path.join(root, "data", "orders.csv"))
    converted = convert_all(dedupe_orders(rows), config["base_currency"], rates)
    os.makedirs(os.path.join(root, "out"), exist_ok=True)
    with open(os.path.join(root, "out", "converted.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["id", "customer", "date", "currency", "amount", "base_amount"])
        for row in converted:
            writer.writerow([row["id"], row["customer"], row["date"], row["currency"], row["amount"], row["base_amount"]])
    return converted


def read_converted(root):
    """Reads out/converted.csv back as rows."""
    with open(os.path.join(root, "out", "converted.csv"), encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def stage_totals(root):
    """Computes the customer totals from out/converted.csv and writes out/totals.json."""
    config = read_json(root, "config.json")
    adjustments = load_adjustments(os.path.join(root, "data", "adjustments.csv"))
    totals = customer_totals(read_converted(root), config["tiers"], adjustments)
    with open(os.path.join(root, "out", "totals.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(totals, handle, indent=2)
        handle.write("\n")
    return totals


def stage_render(root):
    """Writes out/report.txt from out/totals.json."""
    batch = read_json(root, "batch.json")
    totals = read_json(root, "out/totals.json")
    count = len([v for v in load_adjustments(os.path.join(root, "data", "adjustments.csv")).values() if v != 0])
    with open(os.path.join(root, "out", "report.txt"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(render_report(totals, batch, count))


def write_csv(root, name, header, rows):
    """Writes rows (dicts) to a file of out/ with the given header columns."""
    with open(os.path.join(root, "out", name), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(header)
        for row in rows:
            writer.writerow([row[column] for column in header])


def stage_regions(root):
    """Writes out/regions.csv from out/totals.json and data/customers.csv."""
    totals = read_json(root, "out/totals.json")
    countries = load_countries(os.path.join(root, "data", "customers.csv"))
    write_csv(root, "regions.csv", ["country", "customers", "gross", "net"], region_rows(totals, countries))


def stage_invoices(root):
    """Writes out/invoices.csv from out/totals.json and out/converted.csv."""
    config, batch = read_json(root, "config.json"), read_json(root, "batch.json")
    holidays = read_json(root, "data/holidays.json") if os.path.exists(os.path.join(root, "data", "holidays.json")) else []
    rows = invoice_rows(read_json(root, "out/totals.json"), read_converted(root), batch, config.get("rate_table", ""), holidays, config.get("min_invoice"))
    write_csv(root, "invoices.csv", ["invoice", "customer", "net", "issued", "due", "rates"], rows)


def stage_carryover(root):
    """Writes out/carryover.json: the customers under min_invoice that are not invoiced."""
    config, batch = read_json(root, "config.json"), read_json(root, "batch.json")
    rows = carryover_rows(read_json(root, "out/totals.json"), batch, config.get("min_invoice"))
    with open(os.path.join(root, "out", "carryover.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(rows, handle, indent=2)
        handle.write("\n")


if __name__ == "__main__":
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    stage_convert(base)
    stage_totals(base)
    stage_render(base)
    stage_regions(base)
    stage_invoices(base)
    stage_carryover(base)
