"""Command line entry: python -m svc.main --check"""
import glob
import json
import os

from svc.loader import load_all

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def count_keys(config_dir):
    """Returns how many keys the config files of a folder hold."""
    total = 0
    for path in glob.glob(os.path.join(config_dir, "*.json")):
        with open(path, encoding="utf-8") as handle:
            total += len(json.load(handle))
    return total


def summary(config_dir):
    """Returns the one line summary of the configs in a folder."""
    configs = load_all(config_dir)
    return f"loaded {len(configs)} services, {sum(len(c) for c in configs.values())} keys"


if __name__ == "__main__":
    print(summary(os.path.join(ROOT, "config")))
