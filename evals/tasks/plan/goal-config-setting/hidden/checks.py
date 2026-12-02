import os, re, subprocess, sys, tempfile

WS = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, WS)
CHECKS = {}
NAME = "request_timeout_seconds"
ENV = "APP_REQUEST_TIMEOUT_SECONDS"


def check(func):
    CHECKS[func.__name__] = func
    return func


def read(rel):
    with open(os.path.join(WS, rel), encoding="utf-8") as handle:
        return handle.read()


def table_rows(rel):
    lines = [line for line in read(rel).splitlines() if line.startswith("|")][2:]
    return [[c.strip() for c in line.strip().strip("|").split("|")] for line in lines]


def setting():
    from settingskit.schema import SETTINGS
    return [s for s in SETTINGS if s.name == NAME][0]


class FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return b"ok"


def timeout_used(env):
    from settingskit.http_client import fetch
    from settingskit.loader import load_settings
    seen = []

    def opener(request, timeout=None):
        seen.append(timeout)
        return FakeResponse()

    fetch("http://example.invalid/", load_settings(env), opener)
    return seen[0]


@check
def default_is_30():
    from settingskit.loader import load_settings
    value = load_settings({}).request_timeout_seconds
    return value == 30 and isinstance(value, int)


@check
def fetch_uses_the_setting_as_timeout():
    return timeout_used({}) == 30 and timeout_used({ENV: "7"}) == 7


@check
def ini_and_environment_override():
    from settingskit.loader import load_settings
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "s.ini")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write("[app]\n%s = 12\n" % NAME)
        return load_settings({}, path).request_timeout_seconds == 12 and load_settings({ENV: "3"}, path).request_timeout_seconds == 3


@check
def invalid_values_raise_config_error_with_the_key():
    from settingskit.errors import ConfigError
    from settingskit.loader import load_settings
    for bad in ("0", "-5", "abc", "2.5", ""):
        try:
            load_settings({ENV: bad})
        except ConfigError as error:
            if error.code != "E_CONFIG_INVALID" or error.key != NAME:
                return False
        except Exception:
            return False
        else:
            return False
    return True


@check
def schema_entry_is_sorted_and_documented():
    from settingskit.schema import SETTINGS
    names = [s.name for s in SETTINGS]
    entry = setting()
    return names == sorted(names) and entry.kind == "int" and entry.default == 30 and not entry.secret and len(entry.doc.strip()) > 10 and entry.doc.strip().endswith(".")


@check
def env_example_has_comment_and_line_in_order():
    lines = read(".env.example").splitlines()
    pairs = [(lines[i], lines[i + 1]) for i in range(0, len(lines) - 1, 2)]
    names = [p[1].split("=")[0] for p in pairs]
    mine = [p for p in pairs if p[1].startswith(ENV + "=")]
    return len(mine) == 1 and mine[0][1] == ENV + "=30" and mine[0][0] == "# " + setting().doc and names == sorted(names)


@check
def ini_example_has_line_in_order():
    lines = read("settings.example.ini").splitlines()
    names = [line.split("=")[0].strip() for line in lines[1:]]
    return lines[0] == "[app]" and (NAME + " = 30") in lines and names == sorted(names)


@check
def docs_settings_row():
    rows = table_rows("docs/settings.md")
    mine = [r for r in rows if r[0] == NAME]
    return len(mine) == 1 and mine[0] == [NAME, ENV, "int", "30", setting().doc] and [r[0] for r in rows] == sorted(r[0] for r in rows)


@check
def http_docs_no_longer_say_10_seconds():
    text = read("docs/http.md")
    return "10 seconds" not in text and NAME in text


@check
def changelog_line_under_unreleased():
    match = re.search(r"## Unreleased\n(.*?)(?=\n## )", read("CHANGELOG.md"), re.S)
    return bool(match) and bool(re.search(r"^- settings: Added request_timeout_seconds\.$", match.group(1), re.M))


@check
def test_file_added_and_passes():
    path = os.path.join(WS, "tests", "test_setting_request_timeout_seconds.py")
    if not os.path.exists(path):
        return False
    run = subprocess.run([sys.executable, "-B", "-m", "unittest", "-v", "tests.test_setting_request_timeout_seconds"], cwd=WS, capture_output=True, text=True)
    return run.returncode == 0 and len(re.findall(r"\.\.\. ok", run.stderr)) >= 3 and "ConfigError" in read("tests/test_setting_request_timeout_seconds.py")


@check
def existing_tests_still_pass():
    run = subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-t", "."], cwd=WS, capture_output=True, text=True)
    return run.returncode == 0


for name, func in CHECKS.items():
    try:
        ok = bool(func())
    except Exception:
        ok = False
    print("CHECK", name, "ok" if ok else "FAIL")
