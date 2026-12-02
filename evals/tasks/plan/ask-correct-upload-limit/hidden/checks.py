import importlib, os, re, subprocess, sys, tempfile

W = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, W)
MB = 1024 * 1024
ORIGINAL_TESTS = {"test_handler.py", "test_limit_upload_quota_mb.py", "test_config.py", "test_cli.py", "test_helpers.py", "test_validate.py", "test_storage.py", "test_audit.py", "test_settings_docs.py"}
CHECKS = []


def check(fn):
    CHECKS.append(fn)
    return fn


def fresh(**env):
    for key in ("UPLOAD_MAX_MB", "UPLOAD_QUOTA_MB"):
        os.environ.pop(key, None)
    os.environ.update(env)
    for name in [m for m in sys.modules if m == "uploads" or m.startswith("uploads.")]:
        del sys.modules[name]
    storage = importlib.import_module("uploads.storage")
    storage.STORAGE_DIR = tempfile.mkdtemp()
    return importlib.import_module("uploads.handler").handle_upload, storage, importlib.import_module("uploads.audit")


def req(*sizes, user="u", names=None):
    return {"user": user, "files": [{"name": (names or {}).get(i, f"f{i}.txt"), "data": b"x" * size} for i, size in enumerate(sizes)]}


def rejected(r, code="too_large", status=413):
    return r["status"] == status and r["body"]["error"]["code"] == code


def read(rel):
    p = os.path.join(W, rel)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else ""


@check
def one_file_over_5_mb_is_refused_with_413_too_large():
    up, _, _ = fresh()
    assert rejected(up(req(5 * MB + 1)))


@check
def several_files_adding_up_to_over_5_mb_are_refused():
    up, _, _ = fresh()
    assert rejected(up(req(2 * MB, 2 * MB, 2 * MB)))


@check
def a_total_of_exactly_5_mb_is_accepted_and_one_byte_more_is_not():
    up, _, _ = fresh()
    assert up(req(2 * MB + MB // 2, 2 * MB + MB // 2))["status"] == 200
    assert rejected(up(req(2 * MB + MB // 2, 2 * MB + MB // 2 + 1)))


@check
def many_small_files_under_5_mb_in_total_are_accepted():
    up, storage, _ = fresh()
    assert up(req(MB, MB, MB, MB))["status"] == 200 and len(storage.list_files("u")) == 4


@check
def a_refused_request_stores_nothing():
    up, storage, _ = fresh()
    assert rejected(up(req(MB, MB, 4 * MB)))
    assert storage.list_files("u") == []


@check
def message_names_the_limit_in_megabytes_and_follows_the_setting():
    up, _, _ = fresh()
    assert re.search(r"\b5\s*(mb|megabytes?)\b", up(req(3 * MB, 3 * MB))["body"]["error"]["message"], re.I)
    up, _, _ = fresh(UPLOAD_MAX_MB="2")
    r = up(req(MB, MB + 1))
    assert rejected(r) and re.search(r"\b2\s*(mb|megabytes?)\b", r["body"]["error"]["message"], re.I), r


@check
def upload_max_mb_changes_the_limit_and_defaults_to_5_in_config():
    up, _, _ = fresh(UPLOAD_MAX_MB="2")
    assert up(req(MB, MB))["status"] == 200 and rejected(up(req(2 * MB + 1)))
    fresh()
    assert str(importlib.import_module("uploads.config").DEFAULTS.get("UPLOAD_MAX_MB")) == "5"


@check
def a_refused_upload_is_logged_with_user_and_code():
    up, _, audit = fresh()
    up(req(3 * MB, 3 * MB, user="zed"))
    assert ("zed", "too_large") in audit.REJECTIONS


@check
def a_request_with_no_files_is_refused_with_400_no_files_and_logged():
    up, _, audit = fresh()
    assert rejected(up({"user": "u", "files": []}), "no_files", 400)
    assert ("u", "no_files") in audit.REJECTIONS


@check
def checks_run_in_the_documented_order_names_then_size_then_quota():
    up, _, _ = fresh()
    assert rejected(up(req(6 * MB, names={0: "bad.exe"})), "invalid_name", 400)
    up, _, _ = fresh(UPLOAD_QUOTA_MB="1")
    assert rejected(up(req(6 * MB)))
    assert rejected(up(req(2 * MB // 1)), "quota_exceeded")


@check
def cli_help_lists_upload_max_mb_with_its_default():
    run = subprocess.run([sys.executable, "-B", "-m", "uploads.cli", "--help"], cwd=W, capture_output=True, text=True, timeout=30)
    assert re.search(r"UPLOAD_MAX_MB.*\(default 5\)", run.stdout), run.stdout


@check
def docs_table_has_a_too_large_413_row_and_the_changelog_has_an_uploads_line():
    assert re.search(r"^\|\s*too_large\s*\|\s*413\s*\|", read("docs/UPLOADS.md"), re.M)
    assert re.search(r"^\|\s*UPLOAD_MAX_MB\s*\|\s*5\s*\|\s*\S", read("docs/SETTINGS.md"), re.M), "settings row"
    rows = re.findall(r"^\|[^|\n]*\|\s*(UPLOAD_\w+)\s*\|([^|\n]*)\|", read("docs/LIMITS.md"), re.M)
    applies = dict(rows)
    cell = applies.get("UPLOAD_MAX_MB", "").lower()
    says_each_file = re.search(r"\b(one|each|every|single|per|a) file\b", cell) and not re.search(r"total|together|combined|sum|whole|\ball\b|aggregate|add up|files", cell)
    assert "request" in cell and not says_each_file, rows
    assert sorted(applies) == ["UPLOAD_MAX_MB", "UPLOAD_QUOTA_MB"], rows
    section = read("CHANGELOG.md").split("## Unreleased", 1)[1].split("\n## ", 1)[0]
    assert re.search(r"^- \[uploads\] .*(5 MB|limit|large|upload|refus|size|megabyte).*\.$", section, re.M | re.I), section


@check
def new_tests_exist_and_the_whole_suite_passes():
    new = [n for n in os.listdir(os.path.join(W, "tests")) if n.startswith("test_") and n.endswith(".py") and n not in ORIGINAL_TESTS]
    assert new and sum(len(re.findall(r"def test_", read("tests/" + n))) for n in new) >= 3, new
    assert "test_limit_upload_max_mb.py" in new, "tests for a limit go in tests/test_limit_<setting in lower case>.py"
    for n in new:
        if n.startswith("test_limit_"):
            assert all(m.startswith("test_limit_") for m in re.findall(r"def (test_\w+)", read("tests/" + n))), f"method names in {n}"
    env = {**os.environ, "PYTHONPATH": W, "PYTHONDONTWRITEBYTECODE": "1"}
    env.pop("UPLOAD_MAX_MB", None); env.pop("UPLOAD_QUOTA_MB", None)
    run = subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"], cwd=W, env=env, capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr[-300:]


for fn in CHECKS:
    try:
        fn()
        print("CHECK", fn.__name__, "PASS")
    except BaseException as error:
        print("CHECK", fn.__name__, "FAIL", repr(error)[:150])
