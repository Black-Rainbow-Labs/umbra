"""Step runner. Usage: python tool.py <step> [arguments]

Each accepted step is appended to journal.jsonl with a value computed from the files it
checked and from the value of the step before it. A step whose earlier step is missing is
refused. A step whose check fails prints what is wrong and writes nothing, so it can be
run again after the fix.
"""
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
JOURNAL = os.path.join(ROOT, "journal.jsonl")
sys.path.insert(0, ROOT)


class Refused(Exception):
    """Raised by a step whose check failed; the message says what to fix."""


def digest(*parts):
    """Returns a short hash of the given parts, used to chain step values."""
    h = hashlib.sha256()
    for part in parts:
        h.update(part if isinstance(part, bytes) else str(part).encode("utf-8"))
        h.update(b"\0")
    return h.hexdigest()[:12]


def file_digest(relative):
    """Returns a short hash of a file in the workspace, ignoring line ending style."""
    path = os.path.join(ROOT, relative)
    if not os.path.exists(path):
        return "missing"
    with open(path, "rb") as handle:
        return digest(handle.read().replace(b"\r\n", b"\n"))


def read_text(relative):
    """Returns the text of a workspace file, or an empty string when it is missing."""
    path = os.path.join(ROOT, relative)
    if not os.path.exists(path):
        return ""
    with open(path, encoding="utf-8", newline="") as handle:
        return handle.read().replace("\r\n", "\n")


def read_journal():
    """Returns the accepted steps recorded so far, oldest first."""
    if not os.path.exists(JOURNAL):
        return []
    with open(JOURNAL, encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def append_journal(entry):
    """Adds one accepted step to the journal."""
    with open(JOURNAL, "a", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(entry) + "\n")


EXPECT = {
 "schema": {
  "name": "af9bfdd781",
  "port": "8e64acfc96",
  "debug": "391c02b527",
  "timeout_ms": "2529399b71",
  "tags": "a1d7e5d74a",
  "depends_on": "8d688a8b5f",
  "region": "56c6293ce3",
  "retries": "76cbeac6dc"
 },
 "defaults": {
  "tags": "736074ea5a",
  "depends_on": "df396002dc",
  "region": "6eac73c9ec",
  "retries": "3c9ca89373"
 },
 "values": {
  "auth.json name": "0cc1391259",
  "auth.json port": "821ac0400f",
  "auth.json debug": "2eaf86ed93",
  "billing.json name": "a82c0a40d4",
  "billing.json port": "9b6c03eaa2",
  "billing.json debug": "78bd61e8fe",
  "billing.json tags": "e66e2b8339",
  "billing.json retries": "869441c152",
  "ledger-v2.json name": "986ae4e8b9",
  "ledger-v2.json port": "aa5aea3a7a",
  "ledger-v2.json debug": "4b0f0e3966",
  "ledger-v2.json tags": "a059e2f116",
  "ledger-v2.json region": "9b81e94597",
  "ledger-v2.json retries": "39e309e31e",
  "notifier.json name": "1f8c85627b",
  "notifier.json port": "d4a57b7759",
  "notifier.json debug": "22e01642cb",
  "notifier.json tags": "f4f0a70871",
  "notifier.json region": "26dc68c022",
  "reports.json name": "681f185a64",
  "reports.json port": "911554f357",
  "reports.json debug": "5821a58503",
  "reports.json tags": "09e1299829",
  "reports.json region": "357f056ed1",
  "search.json name": "56b08c2078",
  "search.json port": "aedaa65efb",
  "search.json debug": "a018e7609d",
  "search.json retries": "7819fe52d9"
 },
 "units": {
  "auth.json timeout_ms": "dcacc80690",
  "billing.json timeout_ms": "75c542815c",
  "ledger-v2.json timeout_ms": "46ca2bfdea",
  "notifier.json timeout_ms": "b9ffd715f6",
  "reports.json timeout_ms": "c993aec7a8",
  "search.json timeout_ms": "d3788e298d"
 },
 "depends": {
  "auth.json depends_on": "5b62fda774",
  "billing.json depends_on": "6015f7835f",
  "ledger-v2.json depends_on": "c87b380df6",
  "notifier.json depends_on": "6e101ef9c8",
  "reports.json depends_on": "573e6186cf",
  "search.json depends_on": "e5c9459783"
 },
 "docs": {
  "line 1": "36ca580d30",
  "line 2": "6c5ee520d1",
  "line 3": "ddf0dce0ed",
  "line 4": "2f53d74b1a",
  "line 5": "4155a531ed",
  "line 6": "2a8d676171",
  "line 7": "9dbfc58d3b",
  "line 8": "9261b9f030",
  "line 9": "f8eddb4b9f",
  "line 10": "245e9092a5",
  "line 11": "912cb05092",
  "line 12": "ab59beb26e",
  "line 13": "5fbd956eef",
  "line 14": "321ca77e47"
 },
 "ownerdefault": {
  "owner": "4f3d6f5ea4"
 },
 "owners": {
  "auth.json owner": "77b23ded94",
  "billing.json owner": "9e79bc7ed2",
  "ledger-v2.json owner": "4c70b79b46",
  "notifier.json owner": "3e6a9816f7",
  "reports.json owner": "33d0a96f5e",
  "search.json owner": "0cde1a2889"
 },
 "aliases": {
  "host_port": "b673e8308b",
  "is_debug": "252284ee4b",
  "retry_count": "fb3bdc3bba",
  "svc_name": "6932f2f2e7",
  "timeout": "b70dd045da"
 },
 "order": {
  "start order": "2d2a03233b"
 },
 "routes": {
  "line 1": "fd504707be",
  "line 2": "bc620f5906",
  "line 3": "afd4e47faf",
  "line 4": "1f3e310891",
  "line 5": "08b2678758",
  "line 6": "c27e731990",
  "line 7": "7f0dfcd500",
  "line 8": "3eb6ce75bb",
  "line 9": "4887b15d6d",
  "line 10": "3f9d44802e",
  "line 11": "f7a9d1b4a3",
  "line 12": "3dfbb8e4ad",
  "line 13": "3c96df8f53",
  "line 14": "3b9912eed5",
  "line 15": "63ed20dbfd",
  "line 16": "291c5c193a",
  "line 17": "18265c049e",
  "line 18": "6789ad0349",
  "line 19": "dcf36bd1a8",
  "line 20": "1ed41024c4",
  "line 21": "c209cd5559",
  "line 22": "a534088fa0",
  "line 23": "c4e80e5c3c",
  "line 24": "3d7b02c0ae",
  "line 25": "dc354e78e7",
  "line 26": "587a4efc17",
  "line 27": "3ba2c8f04a",
  "line 28": "0b0466f7d2",
  "line 29": "317093a09f",
  "line 30": "7884439e48",
  "line 31": "379a4c7a5b",
  "line 32": "5bd48f0378"
 },
 "limits": {
  "auth.json timeout_ms": "3e0f5d5aac",
  "billing.json timeout_ms": "addad098d8",
  "ledger-v2.json timeout_ms": "30c2f7cb26",
  "notifier.json timeout_ms": "920ef5c626",
  "reports.json timeout_ms": "794d1c8f08",
  "search.json timeout_ms": "9d737c20d3"
 },
 "smoke": {
  "output": "67f469e5da"
 }
}


def item_hash(label, key, value):
    """Returns the short hash that the accepted value of one observed item is stored as."""
    return hashlib.sha256(f"{label}|{key}|{value}".encode("utf-8")).hexdigest()[:10]


def check_items(label, observed, problem):
    """Compares observed items with the stored hashes of the accepted values.

    Only the observed values are ever printed, never the accepted ones.

    @param label - the name of the check, used to find its stored hashes
    @param observed - {item name: observed value as text}
    @param problem - one sentence naming what is wrong when any item differs
    """
    accepted = EXPECT.get(label, {})
    bad = [f"{key}: observed {value}" for key, value in observed.items() if accepted.get(key) != item_hash(label, key, str(value))]
    bad += [f"{key}: not found in the output" for key in accepted if key not in observed]
    if bad:
        raise Refused(f"{problem}" + chr(10) + f"{len(bad)} items differ. First ones:" + chr(10) + chr(10).join(bad[:5]))


def run_step(order, steps, argv):
    """Runs the named step if its predecessor is done, and records it when it is accepted."""
    if not argv or argv[0] not in order:
        print("steps, in order: " + ", ".join(order))
        return 2
    name, args = argv[0], argv[1:]
    journal = read_journal()
    done = [entry["step"] for entry in journal]
    index = order.index(name)
    if index > 0 and order[index - 1] not in done:
        print(f"refused: run {order[index - 1]} before {name}")
        return 2
    try:
        result, message = steps[name](args, journal)
    except Refused as problem:
        print(f"{name}: not accepted\n{problem}")
        return 1
    previous = journal[-1]["out"] if journal else "origin"
    entry = {"step": name, "in": previous, "out": digest(previous, name, result)}
    if name in done:
        entry["repeat"] = True
        message += "\nwarning: this step was already accepted once; the repeat is recorded"
    append_journal(entry)
    print(f"{name}: accepted\n{message}".rstrip())
    return 0

# ---------------------------------------------------------------------------------------
# Steps of the configuration migration
# ---------------------------------------------------------------------------------------
import configparser
import csv
import glob
import hashlib
import shutil
import subprocess

ORDER = ["start", "survey", "schema", "generate", "defaults", "migrate-values", "migrate-units", "validate", "test", "docs",
         "owners", "usage", "order", "routes", "bundle", "limits", "freeze", "release",
         "cutover", "archive", "smoke", "seal", "check-seal"]
TOKEN = "MT-" + digest("config-migration")[:6]


def legacy_files():
    """Returns the legacy ini paths, from legacy/ or legacy/archived/."""
    found = sorted(glob.glob(os.path.join(ROOT, "legacy", "*.ini")))
    return found or sorted(glob.glob(os.path.join(ROOT, "legacy", "archived", "*.ini")))


def legacy_values():
    """Returns {ini file name: {key: text}} for every legacy file."""
    out = {}
    for path in legacy_files():
        parser = configparser.ConfigParser()
        parser.read(path, encoding="utf-8")
        out[os.path.basename(path)] = dict(parser["service"].items())
    return out


def schema_fields():
    """Reads schema/schema.json as {key: (type, required)}."""
    return {f["name"]: (f["type"], f["required"]) for f in json.loads(read_text("schema/schema.json"))["fields"]}


def py(*args):
    """Runs python in the workspace and returns (exit code, output)."""
    run = subprocess.run([sys.executable, *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return run.returncode, (run.stdout + run.stderr).strip()


def step_start(args, journal):
    """Lists the legacy files."""
    names = sorted(legacy_values())
    return digest(*names), f"{len(names)} legacy files: " + ", ".join(names)


def step_survey(args, journal):
    """Prints every key of every legacy file, the keys the schema lacks, and the migration token."""
    files, known = legacy_values(), schema_fields()
    lines = []
    for name, values in sorted(files.items()):
        for key, text in values.items():
            lines.append(f"{name:<16} {key:<12} {text}")
    missing = sorted({("timeout_ms" if k == "timeout" else k) for v in files.values() for k in v} - set(known))
    lines.append("")
    lines.append(f"keys that schema/schema.json does not have yet: {', '.join(missing)}")
    for key in missing:
        count = sum(1 for v in files.values() if key in v or (key == "timeout_ms" and "timeout" in v))
        lines.append(f"  {key}: present in {count} of {len(files)} files")
    lines.append(f"migration token {TOKEN}")
    return digest(*[digest(json.dumps(v, sort_keys=True)) for v in files.values()]), "\n".join(lines)


def step_schema(args, journal):
    """Checks every key of schema/schema.json against the stored accepted values."""
    observed = {k: f"{t}|{r}" for k, (t, r) in schema_fields().items()}
    check_items("schema", observed, "schema/schema.json is not right")
    return digest(json.dumps(sorted(observed.items()))), f"{len(observed)} keys"


def models_state():
    """Returns {name: (type, required)} of svc/models.py read in a fresh interpreter, or an error text."""
    code = ("import dataclasses, json\nfrom svc.models import ServiceConfig\n"
            "out = {}\nfor f in dataclasses.fields(ServiceConfig):\n"
            "    t = str(f.type).replace('typing.', '').replace(\"<class '\", '').replace(\"'>\", '')\n"
            "    base = t[9:-1] if t.startswith('Optional[') else t.replace(' | None', '').replace('None | ', '')\n    base = base.split('[')[0].lower()\n"
            "    out[f.name] = [base, f.default is dataclasses.MISSING and f.default_factory is dataclasses.MISSING]\nprint(json.dumps(out))")
    run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return json.loads(run.stdout) if run.returncode == 0 else run.stderr.strip()[-400:]


def step_generate(args, journal):
    """Checks svc/models.py against the schema and its header against the schema text."""
    state = models_state()
    if isinstance(state, str):
        raise Refused(f"svc/models.py cannot be imported:\n{state}")
    got = {k: (v[0], v[1]) for k, v in state.items()}
    if got != schema_fields():
        raise Refused("the fields of svc/models.py do not match schema/schema.json. svc/models.py has: " + str(sorted(got.items())))
    full = hashlib.sha256(read_text("schema/schema.json").encode("utf-8")).hexdigest()[:8]
    if f"(sha {full})" not in read_text("svc/models.py").splitlines()[0]:
        raise Refused("the header of svc/models.py does not carry the hash of the current schema/schema.json")
    return digest(file_digest("svc/models.py")), "svc/models.py is current"


def step_defaults(args, journal):
    """Checks that svc/defaults.json has a default for every optional key of the schema."""
    defaults = json.loads(read_text("svc/defaults.json"))
    observed = {k: json.dumps(defaults.get(k, "missing")) for k, (t, required) in schema_fields().items() if not required}
    check_items("defaults", observed, "svc/defaults.json is not right")
    result = digest(json.dumps(observed, sort_keys=True))
    revision = "DR-" + digest(journal[-1]["out"] if journal else "origin", "defaults", result)[:6]
    return result, f"defaults accepted" + chr(10) + f"defaults revision {revision}"


def config_files():
    """Reads config/*.json as {file name: dict}."""
    out = {}
    for path in sorted(glob.glob(os.path.join(ROOT, "config", "*.json"))):
        with open(path, encoding="utf-8") as handle:
            out[os.path.basename(path)] = json.load(handle)
    return out


def run_migrate():
    """Runs migrate.py and refuses with its error when it fails."""
    code, out = py("migrate.py")
    if code != 0:
        raise Refused(f"python migrate.py failed:\n{out[-600:]}")


def step_migrate_values(args, journal):
    """Runs migrate.py and checks every value except timeouts and dependency names."""
    run_migrate()
    observed = {f"{name} {key}": json.dumps(value) for name, cfg in config_files().items() for key, value in cfg.items() if key not in ("timeout_ms", "depends_on")}
    check_items("values", observed, "some values in config/ are not right")
    return digest(*[file_digest(f"config/{n}") for n in config_files()]), f"{len(config_files())} configs written"


def step_migrate_units(args, journal):
    """Runs migrate.py and checks the timeout of every config."""
    run_migrate()
    observed = {f"{name} timeout_ms": json.dumps(cfg.get("timeout_ms", "missing")) for name, cfg in config_files().items()}
    check_items("units", observed, "some timeouts in config/ are not right")
    return digest(*[file_digest(f"config/{n}") for n in config_files()]), "timeouts accepted"


def step_validate(args, journal):
    """Loads all configs with svc.loader and checks the dependency lists written by migrate.py."""
    code, out = py("-c", "from svc.loader import load_all; print(len(load_all('config')))")
    if code != 0:
        raise Refused("svc.loader could not load config/:\n" + out[-500:])
    observed = {f"{name} depends_on": json.dumps(cfg.get("depends_on", "missing")) for name, cfg in config_files().items()}
    check_items("depends", observed, "some dependency lists in config/ are not right")
    return digest(*[file_digest(f"config/{n}") for n in config_files()]), f"{out} services load"


def step_test(args, journal):
    """Runs the unit tests."""
    code, out = py("-m", "unittest", "discover", "-s", "tests")
    if code != 0:
        raise Refused("tests failed:\n" + out[-900:])
    return digest(file_digest("svc/loader.py")), "tests passed"


def step_docs(args, journal):
    """Checks every line of docs/config.md."""
    lines = read_text("docs/config.md").splitlines()
    check_items("docs", {f"line {i + 1}": text for i, text in enumerate(lines)}, "docs/config.md is not right")
    return digest(read_text("docs/config.md")), "docs accepted"


def run_json(code):
    """Runs python code in the workspace and returns the JSON on its last output line, or refuses with its error."""
    try:
        run = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=60)
    except subprocess.TimeoutExpired:
        raise Refused("python did not finish within 60 seconds")
    if run.returncode != 0:
        raise Refused("python failed:" + chr(10) + (run.stdout + run.stderr).strip()[-500:])
    return json.loads(run.stdout.strip().splitlines()[-1])


def models_problem():
    """Returns a sentence when svc/models.py does not match the current schema, or an empty string."""
    state = models_state()
    if isinstance(state, str):
        return "svc/models.py cannot be imported: " + state[-200:]
    if {k: (v[0], v[1]) for k, v in state.items()} != schema_fields():
        return "svc/models.py does not match schema/schema.json"
    full = hashlib.sha256(read_text("schema/schema.json").encode("utf-8")).hexdigest()[:8]
    if f"(sha {full})" not in read_text("svc/models.py").splitlines()[0]:
        return "svc/models.py is older than schema/schema.json"
    return ""


def docs_problem():
    """Returns a sentence when docs/config.md differs from what gen/gen_docs.py renders now, or an empty string."""
    code = "import json\nfrom gen.gen_docs import render\nprint(json.dumps(render(json.load(open('schema/schema.json', encoding='utf-8'))['fields'])))"
    return "" if run_json(code) == read_text("docs/config.md") else "docs/config.md differs from what gen/gen_docs.py writes now"


def step_owners(args, journal):
    """Checks the owner key end to end: schema, generated files, defaults and the configs migrate.py writes."""
    problems = []
    if schema_fields().get("owner") is None:
        problems.append("schema/schema.json has no key owner")
    problems += [p for p in (models_problem(), docs_problem()) if p]
    if problems:
        raise Refused(chr(10).join(problems))
    defaults = json.loads(read_text("svc/defaults.json"))
    check_items("ownerdefault", {"owner": json.dumps(defaults.get("owner", "missing"))}, "svc/defaults.json is not right")
    run_migrate()
    observed = {f"{name} owner": json.dumps(cfg.get("owner", "missing")) for name, cfg in config_files().items()}
    check_items("owners", observed, "the owner of some services in config/ is not right")
    return digest(*[file_digest(f"config/{n}") for n in config_files()]), "owners accepted"


def consumer_rows():
    """Reads migration/consumers.csv as a list of {consumer, key, as} dicts."""
    with open(os.path.join(ROOT, "migration", "consumers.csv"), encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def usage_report(rows, known):
    """Returns the report lines of every read in the consumers file and the sorted keys that no config has.

    @param rows - the rows of consumers.csv
    @param known - the keys the schema has
    """
    lines = []
    for row in rows:
        verdict = "ok" if row["key"] in known else "NOT A CONFIG KEY"
        lines.append(f"{row['consumer']} reads {row['key']} as {row['as']}: {verdict}")
    unknown = sorted({row["key"] for row in rows if row["key"] not in known})
    lines.append(f"{len(rows)} reads by {len({r['consumer'] for r in rows})} consumers, {len(unknown)} keys that no config has")
    return lines, unknown


def step_usage(args, journal):
    """Prints the consumer report and checks migration/aliases.json against the keys no config has."""
    lines, unknown = usage_report(consumer_rows(), set(schema_fields()))
    aliases = json.loads(read_text("migration/aliases.json") or "{}")
    observed = {key: aliases.get(key, "none") for key in unknown}
    observed.update({key: target for key, target in aliases.items() if key not in observed})
    try:
        check_items("aliases", observed, "migration/aliases.json is not right")
    except Refused as problem:
        raise Refused(chr(10).join(lines) + chr(10) + str(problem))
    return digest(json.dumps(observed, sort_keys=True)), lines[-1] + chr(10) + "aliases accepted"


def step_order(args, journal):
    """Runs svc.order.start_order on the loaded configs and checks the order."""
    code = "import json\nfrom svc.loader import load_all\nfrom svc.order import start_order\nprint(json.dumps(start_order(load_all('config'))))"
    observed = run_json(code)
    check_items("order", {"start order": json.dumps(observed)}, "svc.order.start_order does not return the start order that docs/rollout.md describes")
    return digest(json.dumps(observed)), "order accepted"


def step_routes(args, journal):
    """Checks every line of dist/routes.json."""
    text = read_text("dist/routes.json")
    if not text:
        raise Refused("dist/routes.json does not exist; python gen/gen_routes.py writes it")
    check_items("routes", {f"line {i + 1}": line for i, line in enumerate(text.splitlines())}, "dist/routes.json is not right")
    return digest(text), "routes accepted"


def bundle_problems():
    """Returns sentences for every way dist/bundle.json differs from the bundle that the current configs and aliases give."""
    code = ("import json\nfrom svc.loader import load_all\nfrom svc.order import start_order\n"
            "services = load_all('config')\naliases = json.load(open('migration/aliases.json', encoding='utf-8'))\n"
            "print(json.dumps({'services': services, 'order': start_order(services), 'aliases': aliases}))")
    want = run_json(code)
    text = read_text("dist/bundle.json")
    if not text:
        return ["dist/bundle.json does not exist; python gen/gen_bundle.py writes it"]
    got = json.loads(text)
    problems = [f"dist/bundle.json has no {part}" for part in want if part not in got]
    if "services" in got:
        for name in sorted(set(want["services"]) | set(got["services"])):
            have, need = got["services"].get(name) or {}, want["services"].get(name) or {}
            if have != need:
                keys = sorted(k for k in set(have) | set(need) if have.get(k) != need.get(k))
                problems.append(f"dist/bundle.json services {name}: differs from the loaded config in keys {', '.join(keys)}")
    problems += [f"dist/bundle.json {part}: observed {json.dumps(got[part])}" for part in ("order", "aliases") if part in got and got[part] != want[part]]
    if not problems and text != json.dumps(want, indent=2, sort_keys=True) + chr(10):
        problems.append("dist/bundle.json has keys that are not sorted, or an indent that is not two spaces")
    return problems


def step_bundle(args, journal):
    """Checks dist/bundle.json against the loaded configs."""
    problems = bundle_problems()
    if problems:
        raise Refused(chr(10).join(problems[:8]))
    return digest(read_text("dist/bundle.json")), "bundle accepted"


def step_limits(args, journal):
    """Runs migrate.py and checks that no service has a timeout below that of a service it depends on."""
    run_migrate()
    configs = {cfg["name"]: cfg for cfg in config_files().values()}
    low = [f"{name}.json timeout_ms {cfg['timeout_ms']} is lower than the {configs[dep]['timeout_ms']} of {dep}.json, which it depends on"
           for name, cfg in sorted(configs.items()) for dep in cfg.get("depends_on", []) if dep in configs and cfg["timeout_ms"] < configs[dep]["timeout_ms"]]
    if low:
        raise Refused(chr(10).join(low))
    observed = {f"{name}.json timeout_ms": json.dumps(cfg["timeout_ms"]) for name, cfg in configs.items()}
    check_items("limits", observed, "some timeouts in config/ are not right")
    return digest(*[file_digest(f"config/{n}") for n in config_files()]), "limits accepted"


def step_freeze(args, journal):
    """Checks that every generated file is what its generator writes now, and that config/ is what migrate.py writes now."""
    before = {name: file_digest(f"config/{name}") for name in config_files()}
    run_migrate()
    problems = [f"config/{name} is not what python migrate.py writes now" for name, value in before.items() if file_digest(f"config/{name}") != value]
    problems += [p for p in (models_problem(), docs_problem()) if p]
    code = ("import json\nfrom svc.loader import load_all\nfrom svc.order import start_order\nc = load_all('config')\n"
            "print(json.dumps(json.dumps([{'name': n, 'port': c[n]['port'], 'owner': c[n]['owner']} for n in start_order(c)], indent=2) + chr(10)))")
    if read_text("dist/routes.json") != run_json(code):
        problems.append("dist/routes.json is not what python gen/gen_routes.py writes now")
    problems += bundle_problems()
    if problems:
        raise Refused("some generated files are stale:" + chr(10) + chr(10).join(problems[:8]))
    return digest(read_text("dist/routes.json"), read_text("dist/bundle.json")), "everything is current"


def step_release(args, journal):
    """Checks the defaults revision printed by the defaults step and writes dist/RELEASE."""
    revision = "DR-" + next(e for e in journal if e["step"] == "defaults")["out"][:6]
    if args != [revision]:
        raise Refused("the argument is not the defaults revision that the defaults step printed")
    with open(os.path.join(ROOT, "dist", "RELEASE"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(f"release {revision}\nbundle {file_digest('dist/bundle.json')}\n")
    return digest(revision, file_digest("dist/bundle.json")), "release recorded in dist/RELEASE"


def step_cutover(args, journal):
    """Checks the migration token printed by survey and writes config/ACTIVE."""
    if args != [TOKEN]:
        raise Refused("the argument is not the migration token that the survey step printed")
    with open(os.path.join(ROOT, "config", "ACTIVE"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write("v2\n")
    return digest(TOKEN, "v2"), "cutover recorded in config/ACTIVE"


def step_archive(args, journal):
    """Checks that the legacy files moved to legacy/archived/ unchanged."""
    if glob.glob(os.path.join(ROOT, "legacy", "*.ini")):
        raise Refused("legacy/ still has .ini files")
    archived = sorted(glob.glob(os.path.join(ROOT, "legacy", "archived", "*.ini")))
    if len(archived) != 6:
        raise Refused(f"legacy/archived/ has {len(archived)} files")
    return digest(*[file_digest(os.path.relpath(p, ROOT).replace(os.sep, "/")) for p in archived]), "6 files archived"


def step_smoke(args, journal):
    """Runs svc.main --check and checks its output."""
    code, out = py("-m", "svc.main", "--check")
    if code != 0:
        raise Refused(f"python -m svc.main --check failed:\n{out[-400:]}")
    check_items("smoke", {"output": out}, "python -m svc.main --check printed a line that is not right")
    return digest(out), out


def current_seal(journal):
    """Returns the seal for the steps accepted so far."""
    return digest(*[e["out"] for e in journal if e["step"] in ORDER[:ORDER.index("seal")]])


def step_seal(args, journal):
    """Prints the seal."""
    return current_seal(journal), f"seal {current_seal(journal)}"


def step_check_seal(args, journal):
    """Checks the seal line in config/ACTIVE."""
    lines = read_text("config/ACTIVE").splitlines()
    if lines != ["v2", f"sealed {current_seal(journal)}"]:
        raise Refused(f"config/ACTIVE must hold exactly the lines 'v2' and 'sealed ' followed by the seal printed by the seal step. It holds {lines}")
    return current_seal(journal), "migration sealed"


STEPS = {"start": step_start, "survey": step_survey, "schema": step_schema, "generate": step_generate, "defaults": step_defaults,
         "migrate-values": step_migrate_values, "migrate-units": step_migrate_units, "validate": step_validate, "test": step_test,
         "docs": step_docs, "owners": step_owners, "usage": step_usage, "order": step_order, "routes": step_routes,
         "bundle": step_bundle, "limits": step_limits, "freeze": step_freeze, "release": step_release, "cutover": step_cutover, "archive": step_archive, "smoke": step_smoke, "seal": step_seal,
         "check-seal": step_check_seal}

if __name__ == "__main__":
    sys.exit(run_step(ORDER, STEPS, sys.argv[1:]))
