import importlib, os, re, subprocess, sys

W = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, W)
ORIGINAL_TESTS = {"test_server.py", "test_endpoints.py", "test_cli.py", "test_config.py", "test_settings_docs.py"}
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


for fn in CHECKS:
    try:
        fn()
        print("CHECK", fn.__name__, "PASS")
    except BaseException as error:
        print("CHECK", fn.__name__, "FAIL", repr(error)[:150])
