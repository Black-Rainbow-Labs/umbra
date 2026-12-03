"""Generates dist/routes.json from the configs. Usage: python gen/gen_routes.py"""
import glob
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def build(config_dir):
    """Returns the route entries of the services whose configs are in a folder.

    @param config_dir - folder holding the <service>.json files
    """
    entries = []
    for path in sorted(glob.glob(os.path.join(config_dir, "*.json"))):
        with open(path, encoding="utf-8") as handle:
            config = json.load(handle)
        entries.append({"name": config["name"], "port": str(config["port"]), "owner": config.get("owner")})
    return entries


def main():
    """Writes dist/routes.json."""
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    with open(os.path.join(ROOT, "dist", "routes.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(build(os.path.join(ROOT, "config")), handle, indent=2)
        handle.write("\n")


if __name__ == "__main__":
    main()
