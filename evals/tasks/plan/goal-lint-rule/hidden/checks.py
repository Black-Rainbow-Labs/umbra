import os, re, subprocess, sys, tempfile

WS = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, WS)
CHECKS = {}


def check(func):
    CHECKS[func.__name__] = func
    return func


def read(rel):
    with open(os.path.join(WS, rel), encoding="utf-8") as handle:
        return handle.read()


def lint(text):
    from miniline.engine import lint_text
    return [f for f in lint_text(text) if f.code == "ML007"]


def find_rule():
    from miniline.rules import all_rules
    return [r for r in all_rules() if r.name == "trailing-whitespace"][0]


def run_unittest(*args):
    return subprocess.run([sys.executable, "-B", "-m", "unittest", *args], cwd=WS, capture_output=True, text=True)


@check
def flags_trailing_whitespace_at_column():
    found = [(f.line, f.column, f.message, f.severity) for f in lint("ok\nbad  \n\tx\t\n   \nfine\n\n")]
    return found == [(2, 4, "trailing whitespace", "warning"), (3, 3, "trailing whitespace", "warning"), (4, 1, "trailing whitespace", "warning")]


@check
def rule_name_severity_and_next_code():
    from miniline.rules import all_rules
    rule = find_rule()
    codes = sorted(r.code for r in all_rules())
    return rule.code == "ML007" and rule.severity == "warning" and len(rule.summary.strip()) > 5 and codes == ["ML00%d" % n for n in range(1, 8)]


@check
def registered_and_listed_by_the_command_line():
    run = subprocess.run([sys.executable, "-B", "-m", "miniline", "rules"], cwd=WS, capture_output=True, text=True)
    return run.returncode == 0 and any(line.startswith("ML007\ttrailing-whitespace\twarning\t") for line in run.stdout.splitlines())


@check
def suppression_comments_are_honored():
    blanket = lint("x  # miniline: ignore  \n")
    listed = lint("x  # miniline: ignore[ML001, ML007]  \n")
    other = lint("x  # miniline: ignore[ML001]  \n")
    return blanket == [] and listed == [] and len(other) == 1


@check
def command_line_reports_a_warning_without_failing():
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "a.txt")
        with open(path, "w", encoding="utf-8", newline="") as handle:
            handle.write("a  \n")
        run = subprocess.run([sys.executable, "-B", "-m", "miniline", "check", path], cwd=WS, capture_output=True, text=True)
        out = run.stdout.replace(path, "a.txt")
    return run.returncode == 0 and out == "a.txt:1:2: ML007 [warning] trailing whitespace\n"


@check
def rule_page_follows_the_template():
    text = read("docs/rules/ML007.md")
    outside = re.sub(r"^```.*?^```", "code block", text, flags=re.M | re.S)
    headings = re.findall(r"^#{1,2} .*$", outside, re.M)
    placeholders = ("One paragraph.", "A short example of text that is reported.", "What to change in the text.")
    sections = [section.strip() for section in re.split(r"^## .*$", outside, flags=re.M)[1:]]
    body_ok = len(sections) == 3 and all(len(section) >= 3 and section not in placeholders for section in sections)
    return headings == ["# ML007 trailing-whitespace", "## What it checks", "## Example", "## How to fix"] and body_ok


@check
def rules_table_row_in_code_order_with_the_rule_summary():
    rows = [line for line in read("docs/rules/README.md").splitlines() if line.startswith("|")][2:]
    cells = [[c.strip() for c in line.strip("|").split("|")] for line in rows]
    rule = find_rule()
    mine = [c for c in cells if c[0] == "ML007"]
    return len(mine) == 1 and mine[0] == ["ML007", "trailing-whitespace", "warning", rule.summary] and [c[0] for c in cells] == sorted(c[0] for c in cells)


@check
def changelog_line_under_unreleased():
    match = re.search(r"## Unreleased\n(.*?)(?=\n## )", read("CHANGELOG.md"), re.S)
    return bool(match) and bool(re.search(r"^- rule: Added ML007 trailing-whitespace\.$", match.group(1), re.M))


@check
def test_file_added_and_passes():
    path = os.path.join(WS, "tests", "test_rule_trailing_whitespace.py")
    if not os.path.exists(path):
        return False
    run = run_unittest("-v", "tests.test_rule_trailing_whitespace")
    return run.returncode == 0 and len(re.findall(r"\.\.\. ok", run.stderr)) >= 2 and "miniline: ignore" in read("tests/test_rule_trailing_whitespace.py")


@check
def existing_tests_still_pass():
    return run_unittest("discover", "-s", "tests", "-t", ".").returncode == 0


for name, func in CHECKS.items():
    try:
        ok = bool(func())
    except Exception:
        ok = False
    print("CHECK", name, "ok" if ok else "FAIL")
