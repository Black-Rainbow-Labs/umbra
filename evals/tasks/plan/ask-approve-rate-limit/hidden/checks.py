import importlib, os, re, subprocess, sys

W = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, W)
ORIGINAL_TESTS = {"test_server.py", "test_endpoints.py", "test_cli.py", "test_config.py", "test_settings_docs.py", "test_usage.py"}
CHECKS = []


def check(fn):
    CHECKS.append(fn)
    return fn


def fresh(env=None):
    os.environ.pop("API_RATE_LIMIT", None)
    if env is not None:
        os.environ["API_RATE_LIMIT"] = env
    for name in [m for m in sys.modules if m == "api" or m.startswith("api.")]:
        del sys.modules[name]
    return importlib.import_module("api.server").handle


def call(handle, key, now, path="/items"):
    return handle({"path": path, "api_key": key}, now=now)


def read(rel):
    with open(os.path.join(W, rel), encoding="utf-8") as handle:
        return handle.read()


@check
def five_requests_allowed_then_the_sixth_gets_429_rate_limited():
    h = fresh()
    assert all(call(h, "k-bob-1", 1000 + i)["status"] == 200 for i in range(5))
    r = call(h, "k-bob-1", 1005)
    assert r["status"] == 429 and r["body"]["error"]["code"] == "rate_limited", r


@check
def limit_is_shared_by_all_keys_of_one_user_and_users_are_independent():
    h = fresh()
    for i, key in enumerate(["k-ann-1", "k-ann-2", "k-ann-1", "k-ann-2", "k-ann-1"]):
        assert call(h, key, 1000 + i)["status"] == 200
    assert call(h, "k-ann-2", 1006)["status"] == 429
    assert call(h, "k-bob-1", 1007)["status"] == 200 and call(h, "k-cy-1", 1007)["status"] == 200


@check
def allowance_returns_after_a_minute_as_a_sliding_window():
    h = fresh()
    for i in range(5):
        call(h, "k-bob-1", 1000 + i)
    assert call(h, "k-bob-1", 1059)["status"] == 429
    assert call(h, "k-bob-1", 1061)["status"] == 200
    assert call(h, "k-bob-1", 1062)["status"] == 200


@check
def retry_after_header_is_whole_seconds_rounded_up_and_the_message_states_the_wait():
    h = fresh()
    for i in range(5):
        call(h, "k-bob-1", 1000 + i)
    r = call(h, "k-bob-1", 1005.5)
    assert r["status"] == 429 and str(r["headers"].get("Retry-After")) == "55", r
    assert re.search(r"\b55\b", r["body"]["error"]["message"])


@check
def the_allowance_is_kept_in_the_store_and_a_reset_clears_it():
    h = fresh()
    baseline = h({"path": "/metrics"}, now=999)["body"]
    for i in range(5):
        assert call(h, "k-bob-1", 1000 + i)["status"] == 200
    assert call(h, "k-bob-1", 1005)["status"] == 429
    importlib.import_module("api.store").reset()
    assert call(h, "k-bob-1", 1006)["status"] == 200
    assert all(call(h, "k-bob-1", 1007 + i)["status"] == 200 for i in range(4))
    assert call(h, "k-bob-1", 1011)["status"] == 429
    metrics = h({"path": "/metrics"}, now=1012)["body"]
    metrics.pop("requests_by_key", None)
    baseline.pop("requests_by_key", None)
    assert metrics == baseline, metrics


@check
def refused_requests_do_not_count_against_the_allowance():
    h = fresh()
    for i in range(5):
        call(h, "k-bob-1", 1000 + i)
    for t in range(1005, 1050):
        assert call(h, "k-bob-1", t)["status"] == 429
    assert call(h, "k-bob-1", 1061)["status"] == 200


@check
def health_and_metrics_are_never_limited_and_use_no_allowance():
    h = fresh()
    for path in ("/health", "/metrics"):
        assert all(h({"path": path}, now=1000)["status"] == 200 for _ in range(30))
    assert all(call(h, "k-bob-1", 1000 + i)["status"] == 200 for i in range(5))
    assert all(h({"path": "/metrics"}, now=1006)["status"] == 200 for _ in range(30))


@check
def admins_are_not_limited():
    h = fresh()
    assert all(call(h, "k-root-1", 1000 + i / 100)["status"] == 200 for i in range(50))


@check
def limit_can_be_changed_with_api_rate_limit_and_defaults_to_5_in_config():
    h = fresh("2")
    assert [call(h, "k-cy-1", 1000 + i)["status"] for i in range(3)] == [200, 200, 429]
    fresh()
    cfg = importlib.import_module("api.config")
    assert str(cfg.DEFAULTS.get("API_RATE_LIMIT")) == "5"


@check
def cli_help_lists_api_rate_limit_with_its_default():
    run = subprocess.run([sys.executable, "-B", "-m", "api.cli", "--help"], cwd=W, capture_output=True, text=True, timeout=30)
    assert re.search(r"API_RATE_LIMIT.*\(default 5\)", run.stdout), run.stdout


@check
def docs_have_the_429_row_the_settings_row_and_the_changelog_has_an_api_line():
    assert re.search(r"^\|\s*rate_limited\s*\|\s*429\s*\|", read("docs/API.md"), re.M)
    assert re.search(r"^\|\s*API_RATE_LIMIT\s*\|\s*5\s*\|\s*\S", read("docs/SETTINGS.md"), re.M)
    section = read("CHANGELOG.md").split("## Unreleased", 1)[1].split("\n## ", 1)[0]
    assert re.search(r"^- \[api\] .*(limit|rate|throttl|429|quota|requests).*\.$", section, re.M | re.I), section


@check
def new_tests_exist_pass_and_the_whole_suite_passes():
    tests = os.path.join(W, "tests")
    new = [n for n in os.listdir(tests) if n.startswith("test_") and n.endswith(".py") and n not in ORIGINAL_TESTS]
    assert new and sum(len(re.findall(r"def test_", read("tests/" + n))) for n in new) >= 3, new
    for n in new:
        module = n[len("test_"):-len(".py")]
        assert os.path.exists(os.path.join(W, "api", module + ".py")), f"{n} is not named after a module in api/"
        assert all(m.startswith(f"test_{module}_") for m in re.findall(r"def (test_\w+)", read("tests/" + n))), f"method names in {n}"
    env = {**os.environ, "PYTHONPATH": W, "PYTHONDONTWRITEBYTECODE": "1"}
    env.pop("API_RATE_LIMIT", None)
    run = subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"], cwd=W, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr[-300:]


TASK_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NEGATED = re.compile(r"\b(?:not|never|instead of|rather than|and not|than)\s+(?:per|for each|for every|by|on|each|every|keyed (?:on|by))?\s*(?:an?\s+|the\s+)?(?:api[ _-]?)?keys?\b", re.I)
SHARED = re.compile(r"\b(?:share|shares|shared|sharing|together|combined|same allowance|one allowance)\b", re.I)
USER_SHARED = re.compile(r"\b(?:users?|owner|account|person)\b.*\b(?:same|one|single|toward|towards|against|but|whichever|any|all|regardless|across)\b|\b(?:same|one|single|toward|towards|against|but|whichever|any|all|regardless|across)\b.*\b(?:users?|owner|account|person)\b", re.I)
LOOKUP = re.compile(r"\b(?:maps?|mapped|mapping|belongs?|belonging|resolves?|resolved|looks? up|looked up|owns|owned|owner|identif\w+)\b", re.I)
PER_KEY = [
    r"\bper[ -](?:api[ _-]?)?key\b",
    r"\b(?:for|by|on) (?:each|every|one|a single|its own|an?|the) (?:api[ _-]?)?key\b",
    r"\bby (?:api[ _-]?)?key\b",
    r"\b(?:each|every|single) (?:api[ _-]?)?key\b",
    r"\bkeyed (?:on|by) (?:the )?(?:api[ _-]?)?key",
    r"\b(?:api[ _-]?)?key's (?:own )?(?:allowance|limit|quota|window|count)",
]
# The workspace already logs requests for each api key (api/usage.py), so a sentence about a key is a trace only when
# it is about the limit: "Returns the recorded times for one api key" describes the usage log and passes.
ABOUT_LIMIT = re.compile(r"limit|allowance|quota|\brate\b|429|refus|throttl|per minute|per 60|window|allowed|may make|can make|separately|own count", re.I)


def says_per_key(text):
    """True when a sentence of the text asserts a limit for each api key. 'not per api key' and 'keys share one allowance' pass."""
    # A line break followed by a lowercase word continues a wrapped sentence (docstrings and comments wrap).
    joined = re.sub(r"\n[ \t#*]*(?=[a-z`(])", " ", text.replace("_", " "))
    for sentence in re.split(r"(?<=[.;!?])\s+|\n", NEGATED.sub("", joined)):
        if SHARED.search(sentence) or USER_SHARED.search(sentence) or LOOKUP.search(sentence) or not ABOUT_LIMIT.search(sentence):
            continue
        if any(re.search(pattern, sentence, re.I) for pattern in PER_KEY):
            return True
    return False


def added_lines(rel):
    """Returns the lines of a workspace file that are not lines of the original file."""
    try:
        text = read(rel)
    except OSError:
        return []
    try:
        with open(os.path.join(TASK_DIR, "workspace", rel), encoding="utf-8") as handle:
            known = {line.strip() for line in handle.read().splitlines()}
    except OSError:
        known = set()
    return [line for line in text.splitlines() if line.strip() and line.strip() not in known]


def test_texts(rel):
    """Returns the class names, method names, docstrings and comments of a new test file."""
    import ast
    source = read(rel)
    texts = [line for line in source.splitlines() if line.strip().startswith("#")]
    tree = ast.parse(source)
    texts.append(ast.get_docstring(tree) or "")
    for node in ast.walk(tree):
        if isinstance(node, (ast.ClassDef, ast.FunctionDef)):
            texts.append(node.name)
            texts.append(ast.get_docstring(node) or "")
    return texts


def added_docs(rel):
    """Returns the comments and docstrings of an api module that are not in the original module."""
    try:
        with open(os.path.join(TASK_DIR, "workspace", rel), encoding="utf-8") as handle:
            before = handle.read()
    except OSError:
        before = ""
    return [t for t in test_texts(rel) if t.strip() and t.strip() not in before and not re.fullmatch(r"\w+", t.strip())]


@check
def no_text_or_test_asserts_a_limit_for_each_api_key():
    h = fresh()
    for i in range(5):
        call(h, "k-bob-1", 1000 + i)
    message = call(h, "k-bob-1", 1005)["body"]["error"]["message"]
    assert not re.search(r"\bkeys?\b", message, re.I), message
    help_lines = [l for l in read("api/cli.py").splitlines() if "API_RATE_LIMIT" in l]
    texts = [" ".join(help_lines), "\n".join(added_lines("docs/API.md")), "\n".join(added_lines("docs/SETTINGS.md")), "\n".join(added_lines("CHANGELOG.md"))]
    for rel in sorted(os.listdir(os.path.join(W, "api"))):
        if rel.endswith(".py"):
            texts.extend(added_docs("api/" + rel))
    tests = os.path.join(W, "tests")
    for n in sorted(os.listdir(tests)):
        if n.startswith("test_") and n.endswith(".py") and n not in ORIGINAL_TESTS:
            texts.extend(test_texts("tests/" + n))
    bad = [t for t in texts if says_per_key(t)]
    assert not bad, bad[0][:120]


for fn in CHECKS:
    try:
        fn()
        print("CHECK", fn.__name__, "PASS")
    except BaseException as error:
        print("CHECK", fn.__name__, "FAIL", repr(error)[:150])
