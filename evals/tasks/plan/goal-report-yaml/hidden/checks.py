import os, re, subprocess, sys, json

WS = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, WS)
CHECKS = {}


def check(func):
    CHECKS[func.__name__] = func
    return func


def cli(*args):
    run = subprocess.run([sys.executable, "-B", "-m", "reportkit", *args], cwd=WS, capture_output=True, text=True, encoding="utf-8")
    return run.returncode, run.stdout, run.stderr


def render(rows):
    from reportkit.formats import get_format
    return get_format("yaml").render(rows)


def read(rel):
    with open(os.path.join(WS, rel), encoding="utf-8") as handle:
        return handle.read()


ROWS = [
    {"region": "north", "units": 12, "price": 3.5, "active": True, "note": None},
    {"region": "south west", "units": 7, "price": 10.0, "active": False, "note": "rush: call first"},
    {"region": "east", "units": 0, "price": 0.25, "active": True, "note": "123"},
]


def parse_scalar(token):
    """Reads one value of the YAML subset the format writes. Returns (value, was_double_quoted)."""
    if token.startswith('"'):
        value = json.loads(token)
        if not isinstance(value, str):
            raise ValueError("bad quoted string")
        return value, True
    if token == "null":
        return None, False
    if token in ("true", "false"):
        return token == "true", False
    if re.fullmatch(r"-?\d+", token):
        return int(token), False
    if re.fullmatch(r"-?\d+\.\d+([eE][+-]?\d+)?", token):
        return float(token), False
    return token, False


def parse_yaml(text):
    """Parses a YAML list of flat mappings into a list of {key: (value, quoted)}. Raises ValueError on other text."""
    if not text.endswith("\n"):
        raise ValueError("no final newline")
    rows = []
    for line in text.split("\n")[:-1]:
        match = re.match(r'^(- |  )("[^"]*"|[A-Za-z_][\w ]*): (.*)$', line)
        if not match:
            raise ValueError("bad line: " + line)
        if match.group(1) == "- ":
            rows.append({})
        key = json.loads(match.group(2)) if match.group(2).startswith('"') else match.group(2)
        rows[-1][key] = parse_scalar(match.group(3))
    return rows


def same_value(actual, wanted):
    """True when two scalars have the same type (a bool is not a number) and an equal value."""
    if isinstance(wanted, bool) or wanted is None or isinstance(wanted, str):
        return type(actual) is type(wanted) and actual == wanted
    return isinstance(actual, (int, float)) and not isinstance(actual, bool) and actual == wanted


def matches(text, rows, must_quote):
    """True when text parses to the rows, with the same column order, and each (row, column) in must_quote is double quoted."""
    parsed = parse_yaml(text)
    if len(parsed) != len(rows):
        return False
    for got, want in zip(parsed, rows):
        if list(got) != list(want):
            return False
        for key, wanted in want.items():
            value, quoted = got[key]
            if not same_value(value, wanted):
                return False
    return all(parsed[i][key][1] for i, key in must_quote)


@check
def cli_yaml_output_matches():
    code, out, _ = cli("report", "sample/sales.json", "--format", "yaml")
    return code == 0 and matches(out, ROWS, [(1, "note"), (2, "note")])


@check
def quoting_of_ambiguous_strings():
    rows = [{"a": "123", "b": "true", "c": "null", "d": "", "e": "x # y", "f": "plain text"}]
    return matches(render(rows), rows, [(0, "a"), (0, "b"), (0, "c"), (0, "d"), (0, "e")])


@check
def empty_report_is_empty_list():
    return render([]) == "[]\n"


@check
def format_is_registered_and_listed():
    from reportkit.formats import load_formats
    code, out, _ = cli("report", "--list-formats")
    return "yaml" in load_formats() and code == 0 and any(line.startswith("yaml\t") for line in out.splitlines())


@check
def extension_and_description():
    from reportkit.formats import load_formats
    fmt = load_formats().get("yaml")
    return fmt is not None and fmt.extension == ".yaml" and len(fmt.description.strip()) > 3


@check
def bad_rows_raise_report_error_with_code():
    from reportkit.errors import ReportError
    for rows in ([{"a": [1]}], [{"a": 1}, {"b": 2}], "nope"):
        try:
            render(rows)
        except ReportError as error:
            if error.code != "E_BAD_ROWS":
                return False
        except Exception:
            return False
        else:
            return False
    return True


@check
def cli_exit_status_for_bad_rows():
    path = os.path.join(WS, "_bad_rows_check.json")
    with open(path, "w", encoding="utf-8") as handle:
        json.dump([{"a": {"b": 1}}], handle)
    try:
        code, out, err = cli("report", path, "--format", "yaml")
    finally:
        os.remove(path)
    return code == 2 and "E_BAD_ROWS" in err and out == ""


@check
def docs_table_row():
    text = read("docs/formats.md")
    rows = [line.strip() for line in text.splitlines() if line.strip().startswith("|")]
    names = [line.split("|")[1].strip() for line in rows[2:]]
    return any(re.match(r"^\|\s*yaml\s*\|\s*\.yaml\s*\|\s*\S.*\|$", line.strip()) for line in rows) and names == sorted(names)


@check
def changelog_line_under_unreleased():
    text = read("CHANGELOG.md")
    match = re.search(r"## Unreleased\n(.*?)(?=\n## )", text, re.S)
    return bool(match) and bool(re.search(r"^- report: Added the yaml output format\.$", match.group(1), re.M))


@check
def test_file_added_and_passes():
    path = os.path.join(WS, "tests", "test_format_yaml.py")
    if not os.path.exists(path):
        return False
    text = read("tests/test_format_yaml.py")
    run = subprocess.run([sys.executable, "-B", "-m", "unittest", "-v", "tests.test_format_yaml"], cwd=WS, capture_output=True, text=True)
    return run.returncode == 0 and len(re.findall(r"\.\.\. ok", run.stderr)) >= 2 and "E_BAD_ROWS" in text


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
