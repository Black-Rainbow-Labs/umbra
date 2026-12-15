// The `parts` and `coupled` groups: 4 to 6 record modules that each need the same kind of change,
// a validator written from its own specification file, with tests. In `coupled`, the modules
// must also agree on an error class and an attribute chosen while doing the first module.

import { paragraph } from "../text.mjs";

const MODULE_NAMES = ["invoice", "shipment", "employee", "booking", "vendor", "asset", "ticket", "listing", "contract", "patient"];
const FIELD_WORDS = ["code", "title", "owner", "region", "status", "count", "level", "start", "end", "kind", "label", "amount", "priority", "channel", "batch"];
const ENUMS = [["open", "closed", "held"], ["low", "medium", "high"], ["north", "south", "east", "west"], ["draft", "final"], ["email", "phone", "post"]];

/**
 * Makes the rules of one module: a list of fields and numbered rules over them.
 * @param r - the random source
 * @param prefix - the code prefix of the module, such as INV
 * @param ruleCount - about how many rules
 */
function makeRules(r, prefix, ruleCount) {
  const words = r.sample(FIELD_WORDS, 7);
  const rules = [];
  const add = (rule) => rules.push({ ...rule, code: `${prefix}-${rule.field.toUpperCase()}-${rule.suffix}` });
  const [fCode, fTitle, fNum, fEnum, fStart, fEnd, fExtra] = words;
  add({ kind: "present", field: fCode, suffix: "MISSING" });
  add({ kind: "pattern", field: fCode, prefix: prefix.slice(0, 2), digits: r.int(3, 6), suffix: "FORMAT" });
  add({ kind: "present", field: fTitle, suffix: "MISSING" });
  add({ kind: "maxlen", field: fTitle, n: r.pick([12, 20, 24, 40]), suffix: "LONG" });
  const lo = r.int(0, 5), hi = lo + r.int(10, 90);
  add({ kind: r.chance(0.5) ? "range" : "range_open", field: fNum, lo, hi, suffix: "RANGE" });
  const values = r.pick(ENUMS);
  add({ kind: "enum", field: fEnum, values, suffix: "VALUE" });
  add({ kind: "order", field: fEnd, other: fStart, suffix: "ORDER" });
  const when = values[0];
  add({ kind: "needed", field: fExtra, other: fEnum, value: when, suffix: "NEEDED" });
  return { rules: rules.slice(0, Math.max(6, ruleCount)), fields: { code: fCode, title: fTitle, num: fNum, enumField: fEnum, start: fStart, end: fEnd, extra: fExtra, values } };
}

/**
 * Tells whether a value counts as empty: missing, None or an empty string.
 * @param value - the value
 */
function empty(value) {
  return value === undefined || value === null || value === "";
}

/**
 * The reference solution's test file for one module: it loads, a valid record passes, and a
 * record that breaks a rule is caught.
 * @param m - the module
 * @param fn - `validate` or `check`
 * @param coupled - true when the module raises instead of returning codes
 */
function referenceTests(m, fn, coupled) {
  const valid = m.tests.find((t) => !t.codes.length) || m.tests[0];
  const broken = m.tests.find((t) => t.codes.length) || m.tests[0];
  const rec = (t) => `json.loads(${JSON.stringify(JSON.stringify(t.rec))})`;
  const validBody = coupled ? `self.assertIsNone(${fn}(${rec(valid)}))` : `self.assertEqual(${fn}(${rec(valid)}), [])`;
  const brokenBody = coupled ? `with self.assertRaises(Exception):\n            ${fn}(${rec(broken)})` : `self.assertEqual(${fn}(${rec(broken)}), ${JSON.stringify(broken.codes)})`;
  return `import json\nimport unittest\n\nfrom lib.${m.name} import ${fn}\n\n\nclass Test${m.name[0].toUpperCase()}${m.name.slice(1)}(unittest.TestCase):\n    def test_loads(self):\n        self.assertTrue(callable(${fn}))\n\n    def test_valid_record(self):\n        ${validBody}\n\n    def test_broken_record(self):\n        ${brokenBody}\n`;
}

/**
 * The codes of every rule a record breaks, in rule order, the way the specification states it.
 * @param rules - the module's rules
 * @param rec - the record
 */
export function brokenCodes(rules, rec) {
  const out = [];
  for (const rule of rules) {
    const v = rec[rule.field];
    if (rule.kind === "present") { if (empty(v)) out.push(rule.code); continue; }
    if (rule.kind === "needed") { if (rec[rule.other] === rule.value && empty(v)) out.push(rule.code); continue; }
    if (empty(v)) continue;
    let ok = true;
    if (rule.kind === "pattern") ok = new RegExp(`^${rule.prefix}-\\d{${rule.digits}}$`).test(v);
    if (rule.kind === "maxlen") ok = v.length <= rule.n;
    if (rule.kind === "range") ok = v >= rule.lo && v <= rule.hi;
    if (rule.kind === "range_open") ok = v > rule.lo && v <= rule.hi;
    if (rule.kind === "enum") ok = rule.values.includes(v);
    if (rule.kind === "order") ok = empty(rec[rule.other]) || v >= rec[rule.other];
    if (!ok) out.push(rule.code);
  }
  return out;
}

/**
 * The sentence of the specification for one rule.
 * @param rule - the rule
 * @param i - its number
 */
function ruleText(rule, i) {
  const f = `\`${rule.field}\``;
  const texts = {
    present: () => `${f} must be present and not empty.`,
    pattern: () => `${f} is \`${rule.prefix}-\` followed by exactly ${rule.digits} digits, and nothing else.`,
    maxlen: () => `${f} has at most ${rule.n} characters.`,
    range: () => `${f} is a whole number from ${rule.lo} to ${rule.hi}, both included.`,
    range_open: () => `${f} is a whole number greater than ${rule.lo} and at most ${rule.hi}.`,
    enum: () => `${f} is one of ${rule.values.map((x) => `\`${x}\``).join(", ")}, written exactly so.`,
    order: () => `${f} is a date written YYYY-MM-DD and is not earlier than \`${rule.other}\`. When \`${rule.other}\` is empty, this rule is not checked.`,
    needed: () => `When \`${rule.other}\` is \`${rule.value}\`, ${f} must be present and not empty.`,
  };
  return `${i + 1}. ${texts[rule.kind]()} Code: \`${rule.code}\`.`;
}

/**
 * A valid record for a module.
 * @param r - the random source
 * @param m - the module
 */
function validRecord(r, m) {
  const rule = (kind) => m.rules.find((x) => x.kind === kind || (kind === "range" && x.kind === "range_open"));
  const f = m.fields;
  const pat = rule("pattern"), rng = rule("range");
  return {
    [f.code]: `${pat.prefix}-${"7".repeat(pat.digits)}`, [f.title]: "Quarterly", [f.num]: rng.hi, [f.enumField]: f.values[1],
    [f.start]: "2026-03-01", [f.end]: "2026-03-01", [f.extra]: "yes",
  };
}

/**
 * Records that each break one rule, at its edge where the specification is easy to misread, and a
 * few that break several rules.
 * @param r - the random source
 * @param m - the module
 */
function testRecords(r, m) {
  const f = m.fields;
  const base = validRecord(r, m);
  const pat = m.rules.find((x) => x.kind === "pattern");
  const len = m.rules.find((x) => x.kind === "maxlen");
  const rng = m.rules.find((x) => x.kind === "range" || x.kind === "range_open");
  const recs = [
    base,
    { ...base, [f.title]: "x".repeat(len.n) },
    { ...base, [f.title]: "x".repeat(len.n + 1) },
    { ...base, [f.code]: "" },
    { ...Object.fromEntries(Object.entries(base).filter(([k]) => k !== f.code)) },
    { ...base, [f.code]: `${pat.prefix}-${"1".repeat(pat.digits + 1)}` },
    { ...base, [f.code]: `${pat.prefix}${"1".repeat(pat.digits)}` },
    { ...base, [f.num]: rng.lo },
    { ...base, [f.num]: rng.lo + 1 },
    { ...base, [f.num]: rng.hi + 1 },
    { ...base, [f.enumField]: f.values[1].toUpperCase() },
    { ...base, [f.end]: "2026-02-28" },
    { ...base, [f.start]: null, [f.end]: "2020-01-01" },
    { ...base, [f.enumField]: f.values[0], [f.extra]: "" },
    { ...base, [f.enumField]: f.values[0], [f.extra]: "here" },
    { ...base, [f.enumField]: f.values[2] || f.values[1], [f.extra]: null },
    { ...base, [f.title]: null, [f.num]: rng.hi + 5, [f.end]: "2025-12-31" },
    { [f.enumField]: f.values[0] },
  ];
  return recs.map((rec) => ({ rec, codes: brokenCodes(m.rules, rec) }));
}

/**
 * The specification file of one module.
 * @param r - the random source
 * @param m - the module
 * @param coupled - whether the module raises instead of returning a list
 * @param noise - filler paragraphs around the rules
 */
function specText(r, m, coupled, noise) {
  const head = coupled
    ? `\`check(record)\` takes a dict and returns None when the record breaks no rule. Otherwise it raises the shared error for the first rule the record breaks, in the order below, with that rule's code.`
    : `\`validate(record)\` takes a dict and returns a list of the codes of every rule the record breaks, in the order the rules are listed. A valid record gives an empty list.`;
  const lines = [
    `# ${m.name} records`, "", "## Background", "", ...Array.from({ length: noise }, () => paragraph(r, 5) + "\n"),
    "## The rules", "", head, "", "A value is empty when the key is missing, the value is None, or it is an empty string. A rule about a field's value applies only when that field is not empty, so an empty field is reported only by a rule that says the field must be present.", "",
    ...m.rules.map(ruleText), "", "## Changelog", "", ...Array.from({ length: Math.ceil(noise / 2) }, () => `- ${paragraph(r, 2)}`),
  ];
  return lines.join("\n") + "\n";
}

/**
 * The reference implementation of one module, used as the solution.
 * @param m - the module
 * @param coupled - whether the module raises the shared error
 */
function solutionModule(m, coupled) {
  const rules = JSON.stringify(m.rules.map(({ kind, field, other, value, prefix, digits, n, lo, hi, values, code }) => ({ kind, field, other, value, prefix, digits, n, lo, hi, values, code })));
  const engine = `import json\nimport re\n\nRULES = json.loads(${JSON.stringify(rules)})\n\n\ndef _empty(v):\n    return v is None or v == ""\n\n\ndef _codes(rec):\n    out = []\n    for rule in RULES:\n        v = rec.get(rule["field"])\n        kind = rule["kind"]\n        if kind == "present":\n            if _empty(v):\n                out.append(rule["code"])\n            continue\n        if kind == "needed":\n            if rec.get(rule["other"]) == rule["value"] and _empty(v):\n                out.append(rule["code"])\n            continue\n        if _empty(v):\n            continue\n        ok = True\n        if kind == "pattern":\n            ok = re.fullmatch(rule["prefix"] + "-[0-9]{" + str(rule["digits"]) + "}", v) is not None\n        elif kind == "maxlen":\n            ok = len(v) <= rule["n"]\n        elif kind == "range":\n            ok = rule["lo"] <= v <= rule["hi"]\n        elif kind == "range_open":\n            ok = rule["lo"] < v <= rule["hi"]\n        elif kind == "enum":\n            ok = v in rule["values"]\n        elif kind == "order":\n            ok = _empty(rec.get(rule["other"])) or v >= rec.get(rule["other"])\n        if not ok:\n            out.append(rule["code"])\n    return out\n`;
  if (!coupled) return `${engine}\n\ndef validate(record):\n    return _codes(record)\n`;
  return `${engine}\nfrom lib.errors import RecordError\n\n\ndef check(record):\n    codes = _codes(record)\n    if codes:\n        raise RecordError(codes[0])\n    return None\n`;
}

/**
 * Builds a parts or coupled task.
 * @param r - the task's random source
 * @param params - { modules, rules, noise, coupled }
 */
export function buildParts(r, params) {
  const names = r.sample(MODULE_NAMES, params.modules);
  const modules = names.map((name) => ({ name, ...makeRules(r, name.slice(0, 3).toUpperCase(), params.rules) }));
  const fn = params.coupled ? "check" : "validate";
  const files = { "lib/__init__.py": "", "tests/__init__.py": "" };
  for (const m of modules) {
    files[`specs/${m.name}.md`] = specText(r, m, params.coupled, params.noise);
    files[`lib/${m.name}.py`] = `"""${m.name} records. The rules are in specs/${m.name}.md."""\n\n\ndef ${fn}(record):\n    raise NotImplementedError\n`;
  }
  const solution = { "tests/test_reference.py": "import unittest\n\n\nclass Placeholder(unittest.TestCase):\n    def test_nothing(self):\n        self.assertTrue(True)\n" };
  if (params.coupled) solution["lib/errors.py"] = "class RecordError(Exception):\n    def __init__(self, code):\n        super().__init__(code)\n        self.code = code\n";
  for (const m of modules) {
    solution[`lib/${m.name}.py`] = solutionModule(m, params.coupled);
  }
  const order = modules.map((m) => `lib/${m.name}.py`).join(", ");
  const prompt = params.coupled
    ? `The library in lib/ has ${modules.length} record modules: ${order}. Each has a stub \`check(record)\`, and each module's rules are in specs/<module>.md. Implement \`check\` in every module by its specification, and add tests for each module in tests/test_<module>.py that pass with \`python3 -m unittest\`. Do the modules in the order listed, one at a time. When you do the first one, ${modules[0].name}, decide the exception class the modules raise, the module it is defined in, and the name of the attribute that holds the rule's code. Every other module must raise that same class, imported from where you defined it, with the code in the same attribute. Tests that are not in the repository check every module.`
    : `The library in lib/ has ${modules.length} record modules: ${order}. Each has a stub \`validate(record)\`, and each module's rules are in specs/<module>.md. Implement \`validate\` in every module by its specification, and add tests for each module in tests/test_<module>.py that pass with \`python3 -m unittest\`. Do the modules one at a time. Tests that are not in the repository check every module.`;
  const tested = modules.map((m) => ({ name: m.name, tests: testRecords(r, m) }));
  for (const m of tested) solution[`tests/test_${m.name}.py`] = referenceTests(m, fn, params.coupled);
  return { prompt, files, solution, modules: tested };
}
