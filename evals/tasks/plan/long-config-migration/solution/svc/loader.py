"""Loads the JSON configs of all services."""
import glob
import json
import os

from svc.models import ServiceConfig, FIELDS

HERE = os.path.dirname(os.path.abspath(__file__))


class ConfigError(Exception):
    """A config that cannot be used."""


def load_defaults():
    """Reads svc/defaults.json."""
    with open(os.path.join(HERE, "defaults.json"), encoding="utf-8") as handle:
        return json.load(handle)


def effective(config, defaults):
    """Returns the config with a default filled in for every optional key it does not set.

    @param config - the service config dict
    @param defaults - {key: default value}
    """
    merged = dict(config)
    for key, value in defaults.items():
        merged[key] = config[key] if key in config else value
    return merged


def load_all(config_dir):
    """Loads every service config in a folder and returns {name: effective dict}.

    @param config_dir - folder holding the <service>.json files
    """
    raw = {}
    for path in sorted(glob.glob(os.path.join(config_dir, "*.json"))):
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
        ServiceConfig(**data)
        raw[data["name"]] = data
    defaults = load_defaults()
    result = {name: effective(data, defaults) for name, data in raw.items()}
    for name, data in result.items():
        for dep in data["depends_on"]:
            if dep not in result:
                raise ConfigError(f"{name} depends on {dep}, which is not a service")
    return result
