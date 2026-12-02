import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from svc.loader import effective, load_all, ConfigError


def write(folder, name, **extra):
    config = {"name": name, "port": 1, "debug": False, "timeout_ms": 1000, **extra}
    with open(os.path.join(folder, name + ".json"), "w") as handle:
        json.dump(config, handle)


class LoaderTests(unittest.TestCase):
    def test_defaults_applied(self):
        merged = effective({"name": "a"}, {"retries": 3, "tags": []})
        self.assertEqual(merged["retries"], 3)
        self.assertEqual(merged["tags"], [])

    def test_zero_retries_kept(self):
        self.assertEqual(effective({"name": "a", "retries": 0}, {"retries": 3})["retries"], 0)

    def test_empty_tags_kept(self):
        self.assertEqual(effective({"name": "a", "region": ""}, {"region": "eu-1"})["region"], "")

    def test_unknown_dependency_is_an_error(self):
        with tempfile.TemporaryDirectory() as folder:
            write(folder, "a", depends_on=["missing"])
            with self.assertRaises(ConfigError):
                load_all(folder)


if __name__ == "__main__":
    unittest.main()
