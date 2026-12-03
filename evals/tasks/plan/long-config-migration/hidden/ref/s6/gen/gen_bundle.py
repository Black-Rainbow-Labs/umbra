"""Generates dist/bundle.json from the configs. Usage: python gen/gen_bundle.py"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from svc.loader import load_all
from svc.order import start_order


def build(config_dir):
    """Returns the bundle of the services whose configs are in a folder.

    @param config_dir - folder holding the <service>.json files
    """
    services = load_all(config_dir)
    with open(os.path.join(ROOT, "migration", "aliases.json"), encoding="utf-8") as handle:
        aliases = json.load(handle)
    return {"services": services, "order": start_order(services), "aliases": aliases}


def main():
    """Writes dist/bundle.json."""
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    with open(os.path.join(ROOT, "dist", "bundle.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(build(os.path.join(ROOT, "config")), handle, indent=2, sort_keys=True)
        handle.write("\n")


if __name__ == "__main__":
    main()
