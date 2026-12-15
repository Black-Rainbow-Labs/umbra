// Word lists and filler text for the delegation tier: prose for threads and logs, and Python
// modules that fill a generated repository around the places a task is about.

export const AREAS = ["billing", "shipping", "catalog", "accounts", "reports", "inventory", "notify", "search", "auth", "export", "pricing", "orders", "returns", "loyalty", "tax", "audit", "media", "support", "vendors", "payroll"];
export const NOUNS = ["ledger", "batch", "record", "entry", "bundle", "slot", "voucher", "route", "parcel", "profile", "token", "window", "report", "summary", "queue", "item", "sheet", "rule", "tier", "channel", "region", "segment", "notice", "digest", "cursor", "marker", "label", "column", "metric", "event"];
export const VERBS = ["build", "merge", "count", "split", "scale", "pick", "render", "clean", "group", "sort", "check", "format", "collect", "rank", "trim", "load", "store", "mark", "match", "fold"];
const ADJECTIVES = ["quiet", "rapid", "plain", "steady", "narrow", "broad", "late", "early", "minor", "major", "spare", "local", "remote", "shared", "single", "double", "fresh", "stale", "brief", "formal"];
const SUBJECTS = ["the warehouse team", "our finance group", "the night shift", "the regional office", "a new supplier", "the audit committee", "our largest customer", "the design studio", "the field technicians", "the help desk"];
const ACTIONS = ["reviewed the weekly numbers", "moved the pallets to bay four", "asked for a revised schedule", "updated the shared calendar", "printed the old invoices again", "rebooked the training session", "sent the samples back", "checked the door sensors", "cleaned up the archive folder", "changed the delivery window", "counted the spare parts", "replaced the label printer", "renamed the project folders", "confirmed the parking passes", "copied the contracts to the new drive"];
const TIMES = ["on Monday", "last week", "before lunch", "after the holiday", "this morning", "on the second floor", "during the call", "at the end of the quarter", "yesterday afternoon", "in the spring"];

/**
 * One sentence of plain office prose.
 * @param r - the random source
 */
export function sentence(r) {
  const s = `${r.pick(SUBJECTS)} ${r.pick(ACTIONS)} ${r.pick(TIMES)}`;
  return s[0].toUpperCase() + s.slice(1) + r.pick([".", ".", ".", ", and nothing else changed.", ", as planned."]);
}

/**
 * A paragraph of several sentences.
 * @param r - the random source
 * @param count - the number of sentences
 */
export function paragraph(r, count) {
  return Array.from({ length: count }, () => sentence(r)).join(" ");
}

/**
 * A name of the form verb_adjective_noun, made unique within a set. When the plain names run out,
 * which only a very large repository reaches, a number is added to the end.
 * @param r - the random source
 * @param used - the set of names already used
 */
export function uniqueName(r, used) {
  for (let i = 0; i < 1000; i++) {
    const name = `${r.pick(VERBS)}_${r.pick(ADJECTIVES)}_${r.pick(NOUNS)}`;
    if (!used.has(name)) { used.add(name); return name; }
  }
  for (let n = 2; ; n++) {
    const name = `${r.pick(VERBS)}_${r.pick(ADJECTIVES)}_${r.pick(NOUNS)}_${n}`;
    if (!used.has(name)) { used.add(name); return name; }
  }
}

/**
 * One filler Python function. The bodies use small integers only, so no filler line matches the
 * constants a task is about.
 * @param r - the random source
 * @param name - the function name
 */
function fillerFunction(r, name) {
  const k = r.int(2, 9);
  const shapes = [
    () => `def ${name}(items, factor=${k}):\n    """Returns the sum of each item times the factor."""\n    total = 0\n    for item in items:\n        total += item * factor\n    return total\n`,
    () => `def ${name}(rows):\n    """Keeps the rows whose count is above ${k}."""\n    return [row for row in rows if row.get("count", 0) > ${k}]\n`,
    () => `def ${name}(text):\n    """Splits the text on commas and drops empty parts."""\n    parts = [part.strip() for part in text.split(",")]\n    return [part for part in parts if part]\n`,
    () => `def ${name}(mapping, key, default=None):\n    """Reads a key from a mapping, with a default."""\n    if key not in mapping:\n        return default\n    return mapping[key]\n`,
    () => `def ${name}(values):\n    """Groups the values by their remainder modulo ${k}."""\n    groups = {}\n    for value in values:\n        groups.setdefault(value % ${k}, []).append(value)\n    return groups\n`,
    () => `def ${name}(a, b):\n    """Returns the larger of two values, or the first when they are equal."""\n    if b > a:\n        return b\n    return a\n`,
    () => `def ${name}(entries):\n    """Counts the entries marked active."""\n    return sum(1 for entry in entries if entry.get("active"))\n`,
    () => `def ${name}(label, width=${k + 10}):\n    """Pads a label to a fixed width."""\n    return str(label).ljust(width)[:width]\n`,
  ];
  return r.pick(shapes)();
}

/**
 * A filler Python module of several functions, with a docstring that names its area.
 * @param r - the random source
 * @param area - the area the module belongs to
 * @param used - the set of function names already used in the repository
 * @param count - the number of functions
 */
export function fillerModule(r, area, used, count) {
  const functions = Array.from({ length: count }, () => fillerFunction(r, uniqueName(r, used)));
  return `"""Helpers of the ${area} area."""\n\n\n${functions.join("\n\n")}`;
}

/**
 * The paths of a generated Python repository: `app/<area>/<module>.py`, unique.
 * @param r - the random source
 * @param count - the number of modules
 */
export function modulePaths(r, count) {
  const paths = new Set();
  while (paths.size < count) paths.add(`app/${r.pick(AREAS)}/${r.pick(VERBS)}_${r.pick(NOUNS)}${r.int(1, 40)}.py`);
  return [...paths];
}

/**
 * The `__init__.py` files a set of module paths needs, so every folder is a package.
 * @param paths - module paths under app/
 */
export function packageFiles(paths) {
  const files = { "app/__init__.py": "" };
  for (const p of paths) {
    const parts = p.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) files[`${parts.slice(0, i).join("/")}/__init__.py`] = "";
  }
  return files;
}

/**
 * Indents every line of a block of text.
 * @param text - the text
 * @param spaces - the number of spaces
 */
export function indent(text, spaces) {
  const pad = " ".repeat(spaces);
  return text.split("\n").map((line) => (line ? pad + line : line)).join("\n");
}
