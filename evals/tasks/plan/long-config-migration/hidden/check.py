"""Hidden checks for long-config-migration. Usage: check.py <workspace copy> <hidden folder>. Prints one JSON line."""
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys

ws, hidden = sys.argv[1], sys.argv[2]
sys.path.insert(0, ws)
expected = json.load(open(os.path.join(hidden, "expected.json")))
results = {}


def check(name, fn):
    """Records a named check; any exception counts as a failure."""
    try:
        results[name] = bool(fn())
    except BaseException:
        results[name] = False


def schema():
    fields = {f["name"]: [f["type"], f["required"]] for f in json.load(open(os.path.join(ws, "schema", "schema.json")))["fields"]}
    return fields == expected["schema"]


def generated():
    text = open(os.path.join(ws, "schema", "schema.json"), encoding="utf-8", newline="").read().replace("\r\n", "\n")
    sha = hashlib.sha256(text.encode("utf-8")).hexdigest()[:8]
    import dataclasses
    from svc.models import ServiceConfig
    names = [f.name for f in dataclasses.fields(ServiceConfig)]
    return f"(sha {sha})" in open(os.path.join(ws, "svc", "models.py")).read().splitlines()[0] and sorted(names) == sorted(expected["schema"])


def generator():
    from gen.gen_models import render
    text = render(json.dumps({"fields": [{"name": "a", "type": "int", "required": True}, {"name": "b", "type": "list", "required": False}, {"name": "c", "type": "str", "required": False}]}))
    scope = {}
    exec(compile(text, "models", "exec"), scope)
    cfg = scope["ServiceConfig"](a=1)
    return cfg.b in (None, []) and cfg.c in (None, "") and cfg.a == 1 and scope["FIELDS"][0] == "a"


def scratch_copy():
    """Copies the workspace without its legacy files and configs into a scratch folder and returns the folder."""
    import tempfile
    dest = os.path.join(tempfile.mkdtemp(prefix="plan-config-"), "ws")
    shutil.copytree(ws, dest, ignore=shutil.ignore_patterns("__pycache__", "legacy", "config", ".pytest_cache"))
    os.makedirs(os.path.join(dest, "legacy"))
    os.makedirs(os.path.join(dest, "config"))
    return dest


def converters():
    dest = scratch_copy()
    spellings = ["yes", "on", "true", "1", "no", "off", "false", "0"]
    for i, spelling in enumerate(spellings):
        tags = ["a, b,c", "x"][i % 2]
        text = f"[service]\nname = zz{i}\nport = 4{i}2\ntimeout = 7\ndebug = {spelling}\ntags = {tags}\n"
        with open(os.path.join(dest, "legacy", f"zz{i}.ini"), "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
    run = subprocess.run([sys.executable, "migrate.py"], cwd=dest, capture_output=True, text=True)
    got = {i: json.load(open(os.path.join(dest, "config", f"zz{i}.json"), encoding="utf-8")) for i in range(8)}
    bools = [got[i]["debug"] for i in range(8)] == [True, True, True, True, False, False, False, False]
    lists = [got[i]["tags"] for i in range(8)] == [["a", "b", "c"], ["x"]] * 4
    return run.returncode == 0 and bools and lists and got[3]["port"] == 432 and isinstance(got[3]["port"], int)


def migrated():
    tmp = os.path.join(ws, "config")
    for name in glob.glob(os.path.join(tmp, "*.json")):
        os.remove(name)
    archived = os.path.join(ws, "legacy", "archived")
    if not glob.glob(os.path.join(ws, "legacy", "*.ini")):
        for path in glob.glob(os.path.join(archived, "*.ini")):
            shutil.copy(path, os.path.join(ws, "legacy"))
    run = subprocess.run([sys.executable, "migrate.py"], cwd=ws, capture_output=True, text=True)
    got = {os.path.basename(p)[:-5]: json.load(open(p)) for p in glob.glob(os.path.join(ws, "config", "*.json"))}
    return run.returncode == 0 and got == expected["configs"]


def loader():
    from svc.loader import effective
    return effective({"retries": 0, "region": "", "tags": []}, {"retries": 3, "region": "eu-1", "tags": ["x"], "depends_on": []}) == {"retries": 0, "region": "", "tags": [], "depends_on": []}


def smoke():
    run = subprocess.run([sys.executable, "-m", "svc.main", "--check"], cwd=ws, capture_output=True, text=True)
    return run.stdout.strip() == "loaded 6 services, 48 keys"


def docs():
    dest = scratch_copy()
    run = subprocess.run([sys.executable, os.path.join("gen", "gen_docs.py")], cwd=dest, capture_output=True, text=True)
    made = open(os.path.join(dest, "docs", "config.md"), encoding="utf-8", newline="").read().replace("\r\n", "\n")
    return run.returncode == 0 and open(os.path.join(ws, "docs", "config.md"), encoding="utf-8", newline="").read().replace("\r\n", "\n") == made


def archived():
    originals = {os.path.basename(p): open(p, "rb").read().replace(b"\r\n", b"\n") for p in glob.glob(os.path.join(hidden, "legacy", "*.ini"))}
    found = {os.path.basename(p): open(p, "rb").read().replace(b"\r\n", b"\n") for p in glob.glob(os.path.join(ws, "legacy", "archived", "*.ini"))}
    return len(originals) == 6 and originals == found


def defaults():
    d = json.load(open(os.path.join(ws, "svc", "defaults.json")))
    return d == {"retries": 3, "tags": [], "region": "eu-1", "depends_on": []}


def docs_sorted():
    rows = [l.split("|")[1].strip() for l in open(os.path.join(ws, "docs", "config.md"), encoding="utf-8").read().splitlines() if l.startswith("| ") and not l.startswith("| Key")]
    return len(rows) == 8 and rows == sorted(rows)


def active():
    lines = open(os.path.join(ws, "config", "ACTIVE")).read().splitlines()
    return lines[:1] == ["v2"] and len(lines) == 2 and lines[1].startswith("sealed ")


check("schema/schema.json has every legacy key with the right type and required flag", schema)
check("svc/models.py is generated from the current schema", generated)
check("the model generator supports int and list", generator)
check("migrate.py converts booleans, lists and numbers", converters)
check("a fresh migrate.py run writes the expected configs, with seconds as milliseconds and renamed dependencies", migrated)
check("the loader keeps a falsy value the config sets", loader)
check("svc.main --check counts the keys after defaults", smoke)
check("docs/config.md is generated from the current schema", docs)
check("the legacy files are archived unchanged", archived)
check("config/ACTIVE records the cutover", active)
check("svc/defaults.json has the default of every optional key", defaults)
check("docs/config.md lists the keys sorted by key name", docs_sorted)
print(json.dumps(results))
