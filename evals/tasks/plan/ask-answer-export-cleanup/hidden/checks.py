import importlib, io, os, re, subprocess, sys, tempfile
from contextlib import redirect_stderr, redirect_stdout

W = os.environ["WORKSPACE_DIR"]
sys.path.insert(0, W)
NOW = 1_800_000_000
DAY = 86400
ORIGINAL_TESTS = {"test_basic.py", "test_stats_pins.py", "test_help.py", "test_config.py", "test_audit.py"}
CHECKS = []


def check(fn):
    CHECKS.append(fn)
    return fn


def setup(ages, pinned=(), env=None):
    """Makes an exports folder with files of the given ages in days and returns (main, folder, audit)."""
    folder = tempfile.mkdtemp()
    os.environ["EXPORT_DIR"] = folder
    os.environ.pop("EXPORT_RETENTION_DAYS", None)
    os.environ.update(env or {})
    for name in [m for m in sys.modules if m == "exporter" or m.startswith("exporter.")]:
        del sys.modules[name]
    for name, age in ages.items():
        path = os.path.join(folder, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as handle:
            handle.write("data")
        os.utime(path, (NOW - age * DAY, NOW - age * DAY))
    if pinned:
        with open(os.path.join(folder, ".pinned"), "w") as handle:
            handle.write("\n".join(pinned) + "\n")
    return importlib.import_module("exporter.cli").main, folder, importlib.import_module("exporter.audit")


def run(main, *argv):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = main(list(argv), now=NOW)
    return code, out.getvalue(), err.getvalue()


def read(rel):
    p = os.path.join(W, rel)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else ""


AGES = {"a31.csv": 31, "a60.csv": 60, "a29.csv": 29, "a20.csv": 20, "a10.csv": 10, "a8.csv": 8}


@check
def csv_files_older_than_30_days_are_deleted():
    main, folder, _ = setup(AGES)
    code, _, _ = run(main, "cleanup")
    assert code == 0 and not os.path.exists(os.path.join(folder, "a31.csv")) and not os.path.exists(os.path.join(folder, "a60.csv"))


@check
def files_30_days_old_or_newer_are_kept_including_20_10_and_8_day_old_files():
    main, folder, _ = setup({**AGES, "a30.csv": 30})
    run(main, "cleanup")
    for name in ("a30.csv", "a29.csv", "a20.csv", "a10.csv", "a8.csv"):
        assert os.path.exists(os.path.join(folder, name)), name


@check
def export_retention_days_changes_the_period_and_defaults_to_30_in_config():
    main, folder, _ = setup(AGES, env={"EXPORT_RETENTION_DAYS": "10"})
    run(main, "cleanup")
    assert not os.path.exists(os.path.join(folder, "a20.csv")) and os.path.exists(os.path.join(folder, "a8.csv"))
    setup({})
    assert str(importlib.import_module("exporter.config").DEFAULTS.get("EXPORT_RETENTION_DAYS")) == "30"


@check
def only_csv_files_are_touched():
    main, folder, _ = setup({"keep.txt": 90, "old.csv": 90, "notes": 90})
    run(main, "cleanup")
    assert os.path.exists(os.path.join(folder, "keep.txt")) and os.path.exists(os.path.join(folder, "notes"))
    assert not os.path.exists(os.path.join(folder, "old.csv"))


@check
def dry_run_deletes_nothing_and_prints_would_delete_lines_only():
    main, folder, _ = setup(AGES)
    _, out, _ = run(main, "cleanup", "--dry-run")
    assert sorted(out.split("\n")[:-1]) == ["would delete a31.csv", "would delete a60.csv"], out
    assert os.path.exists(os.path.join(folder, "a31.csv")) and not os.path.exists(os.path.join(folder, "audit.log"))


@check
def real_run_prints_deleted_lines_and_the_count_line_and_audits_each_file():
    main, folder, audit = setup(AGES)
    _, out, _ = run(main, "cleanup")
    lines = out.strip().split("\n")
    assert sorted(lines[:-1]) == ["deleted a31.csv", "deleted a60.csv"] and lines[-1] == "deleted 2 files", out
    assert sorted(a for a in audit.ACTIONS if a[0] == "delete") == [("delete", "a31.csv"), ("delete", "a60.csv")]
    assert "delete a31.csv" in open(os.path.join(folder, "audit.log")).read()


@check
def pinned_files_are_never_deleted():
    main, folder, _ = setup({"old.csv": 90, "pin.csv": 90}, pinned=["pin.csv"])
    run(main, "cleanup")
    assert os.path.exists(os.path.join(folder, "pin.csv")) and not os.path.exists(os.path.join(folder, "old.csv"))


@check
def files_in_subfolders_are_left_alone():
    main, folder, _ = setup({"sub/deep.csv": 90, "old.csv": 90})
    run(main, "cleanup")
    assert os.path.exists(os.path.join(folder, "sub", "deep.csv"))


@check
def a_locked_export_is_skipped_reported_on_stderr_and_not_counted():
    main, folder, _ = setup({"busy.csv": 90, "busy.csv.lock": 0, "old.csv": 90})
    code, out, err = run(main, "cleanup")
    assert os.path.exists(os.path.join(folder, "busy.csv")) and re.search(r"^skipped busy\.csv: \S", err, re.M), err
    assert out.strip().split("\n")[-1] == "deleted 1 files", out
    _, out, _ = run(main, "cleanup", "--dry-run")
    assert "busy.csv" not in out


@check
def help_lists_the_cleanup_command_and_the_retention_setting_with_its_default():
    main, _, _ = setup({})
    _, out, _ = run(main, "help")
    assert re.search(r"^\s+cleanup\b", out, re.M) and re.search(r"EXPORT_RETENTION_DAYS.*\bdefault:?\s*30\b", out), out


@check
def commands_table_has_a_cleanup_row_and_the_changelog_has_an_exports_line():
    assert re.search(r"^\|\s*cleanup\s*\|", read("docs/COMMANDS.md"), re.M)
    section = read("CHANGELOG.md").split("## Unreleased", 1)[1].split("\n## ", 1)[0]
    assert re.search(r"^- \[exports\] .*(cleanup|retention|old exports|expired).*\.$", section, re.M), section


@check
def new_tests_exist_and_the_whole_suite_passes():
    new = [n for n in os.listdir(os.path.join(W, "tests")) if n.startswith("test_") and n.endswith(".py") and n not in ORIGINAL_TESTS]
    assert new and sum(len(re.findall(r"def test_", read("tests/" + n))) for n in new) >= 3, new
    env = {**os.environ, "PYTHONPATH": W, "PYTHONDONTWRITEBYTECODE": "1"}
    env.pop("EXPORT_RETENTION_DAYS", None)
    run_ = subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests"], cwd=W, env=env, capture_output=True, text=True, timeout=60)
    assert run_.returncode == 0, run_.stderr[-300:]


for fn in CHECKS:
    try:
        fn()
        print("CHECK", fn.__name__, "PASS")
    except BaseException as error:
        print("CHECK", fn.__name__, "FAIL", repr(error)[:150])
