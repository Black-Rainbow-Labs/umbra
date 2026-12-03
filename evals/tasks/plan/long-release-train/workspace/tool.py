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


EXPECT = {}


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
# Steps of the release
# ---------------------------------------------------------------------------------------
import glob
import re
import subprocess

ORDER = ["start", "order", "versions", "engines", "check-core", "check-utils", "check-api", "check-cli", "fragments", "changelog",
         "build", "smoke", "surface", "notes", "docs", "lock", "budget", "deprecated", "pack", "tag", "approve", "publish", "final"]
RELEASE_ID = "r" + digest("release-train")[:5]
APPROVAL = digest("approver", RELEASE_ID)[:6]
PREVIOUS_EXPORTS = {"core": ["VERSION", "parse", "parseVersion"], "utils": ["bump"], "api": ["isCompatible", "userAgent"],
                    "cli": ["clientName", "versionLine"]}
PACKAGES = ["core", "utils", "api", "cli"]
OLD_VERSION = "2.3.1"


def release():
    """Reads release.json."""
    return json.loads(read_text("release.json"))


def package_json(name):
    """Reads the package.json of one package."""
    return json.loads(read_text(f"packages/{name}/package.json"))


def node(*args):
    """Runs node in the workspace and returns (exit code, output)."""
    run = subprocess.run(["node", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return run.returncode, (run.stdout + run.stderr).strip()


def step_start(args, journal):
    """Prints the release id."""
    with open(os.path.join(ROOT, "RELEASE_ID"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(RELEASE_ID + "\n")
    return RELEASE_ID, f"release {RELEASE_ID} for version {release()['version']}\napproval code {APPROVAL}"


def step_order(args, journal):
    """Checks that release.json lists every package after the packages it depends on."""
    order = release()["order"]
    bad = []
    for i, name in enumerate(order):
        for dep in package_json(name).get("dependencies", {}):
            short = dep[7:]
            if short not in order or order.index(short) > i:
                bad.append(f"{name} comes before {short}, which it depends on")
    if sorted(order) != sorted(PACKAGES):
        bad.append("order does not list every package once")
    if bad:
        raise Refused("release.json order is not usable:\n" + "\n".join(bad))
    return digest(*order), f"order {order}"


def step_versions(args, journal):
    """Checks every package version, every internal dependency range and leftover old version text."""
    version = release()["version"]
    bad = []
    for name in PACKAGES:
        pkg = package_json(name)
        if pkg["version"] != version:
            bad.append(f"{name}: version is {pkg['version']}")
        for dep, rng in pkg.get("dependencies", {}).items():
            if rng != f"^{version}":
                bad.append(f"{name}: {dep} range is {rng}")
    leftovers = 0
    for path in glob.glob(os.path.join(ROOT, "packages", "*", "src", "*")):
        with open(path, encoding="utf-8") as handle:
            leftovers += handle.read().count(OLD_VERSION)
    if leftovers:
        bad.append(f"files under packages/*/src still contain the text {OLD_VERSION} ({leftovers} times)")
    if bad:
        raise Refused("\n".join(bad))
    return digest(version, *[file_digest(f"packages/{n}/package.json") for n in PACKAGES]), f"{len(PACKAGES)} packages at {version}"


def node_floor(name):
    """Returns the number N of the `>=N` engines.node value of a package."""
    return int(package_json(name)["engines"]["node"].lstrip(">="))


def step_engines(args, journal):
    """Checks that each package's engines.node is the highest of its own value and those of its dependencies."""
    original = {"core": 18, "utils": 20, "api": 18, "cli": 18}
    bad = []
    for name in release()["order"]:
        deps = [d[7:] for d in package_json(name).get("dependencies", {})]
        want = max([original[name]] + [node_floor(d) for d in deps])
        if node_floor(name) != want:
            bad.append(f"{name}: engines.node is {package_json(name)['engines']['node']}, a dependency or the package needs a higher value" if node_floor(name) < want else f"{name}: engines.node is {package_json(name)['engines']['node']}, higher than any package it depends on needs")
    if bad:
        raise Refused("engines.node values do not follow the README rule:\n" + "\n".join(bad))
    return digest(*[package_json(n)["engines"]["node"] for n in PACKAGES]), "engines.node values accepted"


def package_tests(name):
    """Runs the tests of one package and refuses with the tail of the output when they fail."""
    files = sorted(glob.glob(os.path.join(ROOT, "packages", name, "test", "*.test.js")))
    code, out = node("--test", *files)
    if code != 0:
        lines = [l for l in out.splitlines() if l.strip()]
        raise Refused(f"tests of {name} failed:\n" + "\n".join(lines[-40:]))
    return digest(*[file_digest(f"packages/{name}/src/{f}") for f in sorted(os.listdir(os.path.join(ROOT, "packages", name, "src")))]), f"tests of {name} passed"


def make_test_step(name):
    """Returns the step function that runs the tests of one package."""
    def step(args, journal):
        """Runs the tests of one package."""
        return package_tests(name)
    return step


def step_fragments(args, journal):
    """Runs the fragment check of the changelog script."""
    code, out = node("scripts/changelog.mjs", "--check")
    if code != 0:
        raise Refused(out)
    return digest(*[file_digest(f"changes/{f}") for f in sorted(os.listdir(os.path.join(ROOT, "changes")))]), out


def step_changelog_text():
    """Returns (the section the changelog script builds, the body of CHANGELOG.md after its title)."""
    code, out = node("--input-type=module", "-e", "import {buildSection} from './scripts/changelog.mjs'; process.stdout.write(buildSection())")
    text = read_text("CHANGELOG.md")
    return out, (text.split("\n", 2)[2] if text.startswith("# Changelog\n\n") else "")


def step_changelog(args, journal):
    """Checks that the top section of CHANGELOG.md is the one the script builds."""
    out, body = step_changelog_text()
    if not body.startswith(out):
        raise Refused("the top of CHANGELOG.md is not the section the changelog script builds from the fragments")
    return digest(out), "changelog section accepted"


def surface():
    """Returns the output of scripts/surface.mjs as { package: { exports, missing } }."""
    code, out = node("scripts/surface.mjs", "--json")
    if code != 0:
        raise Refused("scripts/surface.mjs failed:\n" + out)
    return json.loads(out)


def api_rows():
    """Reads the rows of docs/api.md as { package: text of the Exports cell }."""
    rows = {}
    for line in read_text("docs/api.md").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 2 and cells[0] in PACKAGES:
            rows[cells[0]] = cells[1]
    return rows


def step_surface(args, journal):
    """Checks that every exported name reaches src/index.js and that docs/api.md lists the exports of every package."""
    info, rows, bad = surface(), api_rows(), []
    for name in PACKAGES:
        for m in info[name]["missing"]:
            bad.append(f"{name}: {m['file']} exports {m['name']}, which src/index.js does not export")
        listed = ", ".join(info[name]["exports"])
        if rows.get(name) != listed:
            bad.append(f"{name}: docs/api.md row is {rows.get(name)!r}; src/index.js exports {listed!r}")
    if bad:
        raise Refused("exports and docs/api.md do not match:\n" + "\n".join(bad))
    return digest(*[f"{n}:{','.join(info[n]['exports'])}" for n in PACKAGES]), "exports and docs/api.md accepted"


def step_notes(args, journal):
    """Checks that every new export is named in a fragment of its package and that CHANGELOG.md is current."""
    code, out = node("--input-type=module", "-e", "import {readFragments} from './scripts/changelog.mjs'; console.log(JSON.stringify(readFragments()))")
    if code != 0:
        raise Refused(out)
    fragments, info, bad = json.loads(out), surface(), []
    new = [(n, x) for n in PACKAGES for x in info[n]["exports"] if x not in PREVIOUS_EXPORTS[n]]
    for pkg, name in new:
        if not any(f["package"] == pkg and re.search(rf"\b{name}\b", f["text"]) for f in fragments):
            bad.append(f"{pkg}: {name} is new in this release and no fragment for {pkg} names it")
    section = step_changelog_text()
    if not section[1].startswith(section[0]):
        bad.append("the top of CHANGELOG.md is not the section the changelog script builds from the fragments")
    if bad:
        raise Refused("release notes are not complete:\n" + "\n".join(bad))
    return digest(section[0], *[f"{p}.{n}" for p, n in new]), f"{len(new)} new exports are named in fragments; changelog is current"


def step_lock(args, journal):
    """Checks train.lock.json against the packages and the dist files."""
    code, out = node("scripts/lock.mjs", "--check")
    if code != 0:
        raise Refused(out)
    return digest(read_text("train.lock.json")), "lock file accepted"


def budget_problems():
    """Returns what differs between the budget of release.json and the dist file sizes, as sentences."""
    stale = dist_stale()
    if stale is None or stale:
        return ["dist/ is missing or older than the sources, so the budget cannot be checked"]
    held = release().get("budget", {})
    bad = []
    for name, size in dist_sizes().items():
        if held.get(name) is None:
            bad.append(f"{name}: release.json budget has no value")
        elif held[name] != -(-size // 100) * 100:
            bad.append(f"{name}: release.json budget is {held[name]}")
    return bad


def step_budget(args, journal):
    """Checks the budget of release.json against the dist sizes."""
    bad = budget_problems()
    if bad:
        raise Refused("release.json budget does not follow the README:\n" + "\n".join(bad))
    return digest(json.dumps(release()["budget"], sort_keys=True)), "budget accepted"


def step_deprecated(args, journal):
    """Runs scripts/deprecated.mjs and refuses while another package uses a deprecated name."""
    code, out = node("scripts/deprecated.mjs")
    if code != 0:
        raise Refused(out)
    return digest(out), out


def step_approve(args, journal):
    """Checks that release.json holds the approval code printed by the start step."""
    if release()["approval"] != APPROVAL:
        raise Refused(f"release.json approval is {release()['approval']!r}; it is the approval code that the start step printed")
    return digest(APPROVAL), "approval accepted"


FRESH = ("import fs from 'node:fs'; import {readPackages} from './scripts/graph.mjs'; import {sourceHash} from './scripts/build.mjs';"
         "const s=JSON.parse(fs.readFileSync('dist/.stamp.json','utf8')); const p=readPackages();"
         "const bad=Object.keys(p).filter(n=>s[n]!==sourceHash(n,p[n].version)); console.log(bad.join(','));")


def dist_stale():
    """Returns the packages whose dist file was built from other sources, or None when dist is missing."""
    if not os.path.exists(os.path.join(ROOT, "dist", ".stamp.json")):
        return None
    code, out = node("--input-type=module", "-e", FRESH)
    return [n for n in out.split(",") if n] if code == 0 else None


def dist_sizes():
    """Returns {package: size in bytes of dist/<package>.js}."""
    return {n: os.path.getsize(os.path.join(ROOT, "dist", f"{n}.js")) for n in PACKAGES if os.path.exists(os.path.join(ROOT, "dist", f"{n}.js"))}


def step_build(args, journal):
    """Checks that dist/ was built from the current sources and prints the dist sizes."""
    stale = dist_stale()
    if stale is None:
        raise Refused("dist/ is missing or unreadable")
    if stale:
        raise Refused(f"dist/ was built from other sources than the current ones for: {', '.join(stale)}")
    sizes = dist_sizes()
    return digest(file_digest("dist/.stamp.json")), "dist is current\n" + "\n".join(f"dist/{n}.js {s} bytes" for n, s in sizes.items())


def step_smoke(args, journal):
    """Runs the cli bin and checks the line it prints."""
    code, out = node("packages/cli/src/bin.mjs")
    want = f"train v{release()['version']} (server {release()['server']}, compatible)"
    if code != 0 or out != want:
        shown = out.splitlines()
        raise Refused("node packages/cli/src/bin.mjs did not print the expected line. It printed:\n" + "\n".join(shown[:6]))
    return digest(out), out


def docs_problems():
    """Returns what differs between docs/compat.md and the package files and the built dist files, as sentences."""
    rows = {}
    for line in read_text("docs/compat.md").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 4 and cells[0] in PACKAGES:
            rows[cells[0]] = tuple(cells[1:])
    sizes = dist_sizes()
    bad = []
    for name in PACKAGES:
        pkg = package_json(name)
        want = (pkg["version"], pkg["engines"]["node"], str(sizes.get(name)))
        if rows.get(name) != want:
            bad.append(f"{name}: the row holds {rows.get(name)}")
    stale = dist_stale()
    if stale:
        bad.append(f"dist/ is older than the sources of {', '.join(stale)}")
    return bad


def step_docs(args, journal):
    """Checks the rows of docs/compat.md against the package files and the built dist files."""
    bad = docs_problems()
    if bad:
        raise Refused("docs/compat.md does not match the packages and dist files:\n" + "\n".join(bad))
    return digest(read_text("docs/compat.md")), "compat table accepted"


def derived_problems():
    """Returns what differs between the dist files and each file that is written from them."""
    bad = ["docs/compat.md: " + p for p in docs_problems()]
    code, out = node("scripts/lock.mjs", "--check")
    if code != 0:
        bad.append("train.lock.json: " + out)
    return bad + ["release.json: " + p for p in budget_problems()]


def manifest():
    """Reads artifacts/manifest.json, or returns None."""
    text = read_text("artifacts/manifest.json")
    return json.loads(text) if text else None


def step_pack(args, journal):
    """Checks the manifest hash given by the caller."""
    m = manifest()
    if m is None or dist_stale() != []:
        raise Refused("artifacts/manifest.json is missing, or dist/ was built from other sources than the current ones")
    problems = derived_problems()
    if problems:
        raise Refused("these files do not match the current dist files:\n" + "\n".join(problems))
    if args != [m["manifestHash"]]:
        raise Refused("the argument is not the manifestHash of artifacts/manifest.json")
    return m["manifestHash"], f"manifest {m['manifestHash']}"


def step_tag(args, journal):
    """Checks the tag and the manifest hash recorded in release.json."""
    r, m = release(), manifest()
    if r["tag"] != f"v{r['version']}":
        raise Refused(f"release.json tag is {r['tag']!r}; the tag is the letter v and the release version")
    if r["manifest"] != m["manifestHash"]:
        raise Refused(f"release.json manifest is {r['manifest']!r}, which is not the manifest hash accepted by the pack step")
    return digest(r["tag"], r["manifest"]), f"tagged {r['tag']}"


def step_publish(args, journal):
    """Checks the status and writes published/<release id>.json."""
    if release()["status"] != "published":
        raise Refused("set status to 'published' in release.json")
    os.makedirs(os.path.join(ROOT, "published"), exist_ok=True)
    with open(os.path.join(ROOT, "published", f"{RELEASE_ID}.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump({"release": RELEASE_ID, "chain": [e["out"] for e in journal]}, handle)
        handle.write("\n")
    return digest(file_digest("release.json")), "published record written"


def step_final(args, journal):
    """Checks that nothing changed after pack: dist is current, the manifest hash stands, the record matches."""
    m = manifest()
    if dist_stale() != [] or release()["manifest"] != m["manifestHash"]:
        raise Refused("dist/ or release.json changed after the manifest was made")
    if derived_problems():
        raise Refused("docs/compat.md, train.lock.json or the budget changed after the manifest was made")
    chain = json.loads(read_text(f"published/{RELEASE_ID}.json"))["chain"]
    if chain != [e["out"] for e in journal if e["step"] in ORDER[:ORDER.index("publish")]]:
        raise Refused("published record does not match the journal")
    return digest(*chain), "release complete"


STEPS = {"start": step_start, "order": step_order, "versions": step_versions, "check-core": make_test_step("core"),
         "check-utils": make_test_step("utils"), "check-api": make_test_step("api"), "check-cli": make_test_step("cli"),
         "fragments": step_fragments, "changelog": step_changelog, "build": step_build, "smoke": step_smoke, "docs": step_docs,
         "pack": step_pack, "tag": step_tag, "publish": step_publish, "final": step_final, "engines": step_engines,
         "surface": step_surface, "notes": step_notes, "lock": step_lock, "budget": step_budget, "deprecated": step_deprecated,
         "approve": step_approve}

if __name__ == "__main__":
    sys.exit(run_step(ORDER, STEPS, sys.argv[1:]))
