"""Generates dist/routes.json from the configs. Usage: python gen/gen_routes.py"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from svc.loader import load_all
from svc.order import start_order


def build(config_dir):
    """Returns the route entries of the services whose configs are in a folder, in start order.

    @param config_dir - folder holding the <service>.json files
    """
    configs = load_all(config_dir)
    return [{"name": name, "port": configs[name]["port"], "owner": configs[name]["owner"]} for name in start_order(configs)]


def main():
    """Writes dist/routes.json."""
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    with open(os.path.join(ROOT, "dist", "routes.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(build(os.path.join(ROOT, "config")), handle, indent=2)
        handle.write("\n")


if __name__ == "__main__":
    main()
