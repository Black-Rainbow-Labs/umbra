"""Converts legacy/*.ini into config/<service>.json using schema/schema.json. Usage: python migrate.py"""
import configparser
import csv
import glob
import json
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
LEGACY_KEYS = {"timeout": "timeout_ms"}


def convert_value(kind, text):
    """Converts one legacy text value to the type the schema names.

    @param kind - the schema type: str, int, bool or list
    @param text - the value as written in the ini file
    """
    if kind == "int":
        return int(text)
    if kind == "bool":
        return text.strip().lower() in ("yes", "on", "true", "1")
    if kind == "list":
        return [item.strip() for item in text.split(",") if item.strip()]
    return text


def load_owners(renames):
    """Reads migration/owners.csv as {current service name: owner}.

    @param renames - {old service name: new service name}
    """
    with open(os.path.join(ROOT, "migration", "owners.csv"), encoding="utf-8", newline="") as handle:
        return {renames.get(row["service"], row["service"]): row["owner"] for row in csv.DictReader(handle)}


def load_overrides():
    """Reads migration/overrides.json as {service name: timeout_ms}; a missing file gives no overrides."""
    path = os.path.join(ROOT, "migration", "overrides.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def migrate_file(path, kinds, renames):
    """Returns the new config dict of one legacy file.

    @param path - the ini file
    @param kinds - {key: schema type}
    @param renames - {old service name: new service name}
    """
    parser = configparser.ConfigParser()
    parser.read(path, encoding="utf-8")
    result = {}
    for key, text in parser["service"].items():
        key = LEGACY_KEYS.get(key, key)
        if key not in kinds:
            raise KeyError(f"{os.path.basename(path)}: key {key!r} is not in the schema")
        value = convert_value(kinds[key], text)
        if key == "timeout_ms":
            value = value * 1000
        if key == "depends_on":
            value = [renames.get(name, name) for name in value]
        result[key] = value
    return result


def main():
    """Migrates every legacy file and writes the JSON configs."""
    with open(os.path.join(ROOT, "schema", "schema.json"), encoding="utf-8") as handle:
        kinds = {f["name"]: f["type"] for f in json.load(handle)["fields"]}
    with open(os.path.join(ROOT, "migration", "renames.json"), encoding="utf-8") as handle:
        renames = json.load(handle)
    owners = load_owners(renames)
    overrides = load_overrides()
    for path in sorted(glob.glob(os.path.join(ROOT, "legacy", "*.ini"))):
        config = migrate_file(path, kinds, renames)
        if config["name"] in overrides:
            config["timeout_ms"] = overrides[config["name"]]
        if config["name"] in owners:
            config["owner"] = owners[config["name"]]
        target = os.path.join(ROOT, "config", config["name"] + ".json")
        with open(target, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(config, handle, indent=2)
            handle.write("\n")
        print(f"wrote {os.path.relpath(target, ROOT)}")


if __name__ == "__main__":
    main()
