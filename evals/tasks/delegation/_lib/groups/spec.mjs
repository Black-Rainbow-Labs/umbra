// The `spec` group: a text tidying program written from a specification of 10 to 15 numbered
// requirements, applied in order. Two of the requirements in each task are easy to misread: a
// comment line must start with # at its first character, and a cut line is exactly N characters
// long including the three dots. Hidden inputs exercise every requirement.

import { paragraph } from "../text.mjs";

const REQS = {
  comments: { text: () => "Remove every line whose first character is `#`. A line that starts with spaces or tabs and then `#` is kept.", js: (ls) => ls.filter((l) => !l.startsWith("#")), py: "lines = [l for l in lines if not l.startswith('#')]" },
  trim: { text: () => "Remove spaces and tabs at the start and at the end of each line.", js: (ls) => ls.map((l) => l.replace(/^[ \t]+|[ \t]+$/g, "")), py: "lines = [l.strip(' \\t') for l in lines]" },
  tabs: { text: () => "Replace each tab inside a line with one space.", js: (ls) => ls.map((l) => l.replaceAll("\t", " ")), py: "lines = [l.replace('\\t', ' ') for l in lines]" },
  collapse: { text: () => "Replace each run of two or more spaces with one space.", js: (ls) => ls.map((l) => l.replace(/ {2,}/g, " ")), py: "lines = [re.sub(r' {2,}', ' ', l) for l in lines]" },
  blank: { text: () => "Remove every empty line.", js: (ls) => ls.filter((l) => l !== ""), py: "lines = [l for l in lines if l != '']" },
  dedupe: { text: () => "Remove a line when it is the same as the line directly before it. Lines that repeat further apart are kept.", js: (ls) => ls.filter((l, i) => i === 0 || l !== ls[i - 1]), py: "lines = [l for i, l in enumerate(lines) if i == 0 or l != lines[i - 1]]" },
  secret: { text: () => "Replace a line that contains the word `secret` as a whole word, in any mix of capitals, with `[removed]`. A longer word such as `secretary` does not count.", js: (ls) => ls.map((l) => (/\bsecret\b/i.test(l) ? "[removed]" : l)), py: "lines = ['[removed]' if re.search(r'\\bsecret\\b', l, re.I) else l for l in lines]" },
  email: { text: () => "Replace each email address with `<email>`. An address is one or more letters, digits, dots, plus or minus signs, then `@`, then one or more letters, digits or minus signs, then one or more groups of a dot followed by letters, digits or minus signs.", js: (ls) => ls.map((l) => l.replace(/[A-Za-z0-9.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, "<email>")), py: "lines = [re.sub(r'[A-Za-z0-9.+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+', '<email>', l) for l in lines]" },
  dates: { text: () => "Rewrite each date written YYYY-MM-DD, as a whole word, as DD.MM.YYYY.", js: (ls) => ls.map((l) => l.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3.$2.$1")), py: "lines = [re.sub(r'\\b(\\d{4})-(\\d{2})-(\\d{2})\\b', r'\\3.\\2.\\1', l) for l in lines]" },
  money: { text: () => "Rewrite each amount written as `$`, digits, and an optional dot with one or two digits, as `$` and the amount with commas between thousands and exactly two decimals. `$1234.5` becomes `$1,234.50` and `$7` becomes `$7.00`.", js: (ls) => ls.map((l) => l.replace(/\$(\d+)(?:\.(\d{1,2}))?/g, (_, a, b) => `$${Number(a).toLocaleString("en-US")}.${(b || "").padEnd(2, "0")}`)), py: "lines = [re.sub(r'\\$(\\d+)(?:\\.(\\d{1,2}))?', lambda m: '$' + format(int(m.group(1)), ',') + '.' + (m.group(2) or '').ljust(2, '0'), l) for l in lines]" },
  keywords: { text: () => "Write the words `todo`, `fixme` and `note` in capitals wherever they appear as whole words, in any mix of capitals. `todos` is not the word `todo`.", js: (ls) => ls.map((l) => l.replace(/\b(todo|fixme|note)\b/gi, (w) => w.toUpperCase())), py: "lines = [re.sub(r'\\b(todo|fixme|note)\\b', lambda m: m.group(0).upper(), l, flags=re.I) for l in lines]" },
  heading: { text: () => "A line that ends with `:` is a heading. Write each word of a heading, split on single spaces, with its first character in capitals and the rest in lower case.", js: (ls) => ls.map((l) => (l.endsWith(":") ? l.split(" ").map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(" ") : l)), py: "lines = [' '.join(w[:1].upper() + w[1:].lower() for w in l.split(' ')) if l.endswith(':') else l for l in lines]" },
  cut: { text: (p) => `A line longer than ${p.cut} characters is cut so that it is exactly ${p.cut} characters long, ending with \`...\`: keep its first ${p.cut - 3} characters and add \`...\`.`, js: (ls, p) => ls.map((l) => (l.length > p.cut ? l.slice(0, p.cut - 3) + "..." : l)), py: "lines = [l[:CUT - 3] + '...' if len(l) > CUT else l for l in lines]" },
  number: { text: () => "Put the line number in front of each line as three digits, a colon and a space, such as `001: `. Numbering starts at 1 and counts the lines that remain at this step.", js: (ls) => ls.map((l, i) => `${String(i + 1).padStart(3, "0")}: ${l}`), py: "lines = ['%03d: %s' % (i + 1, l) for i, l in enumerate(lines)]" },
  trailer: { text: () => "Add a last line `lines: N`, where N is the number of lines before this line is added.", js: (ls) => [...ls, `lines: ${ls.length}`], py: "lines = lines + ['lines: %d' % len(lines)]" },
};
const MIDDLE = ["trim", "tabs", "collapse", "blank", "dedupe", "secret", "email", "dates", "money", "keywords", "heading", "cut"];

/**
 * The requirement list of one task: comments first, a shuffled middle, then numbering and the
 * trailer when chosen.
 * @param r - the random source
 * @param count - the number of requirements, 10 to 15
 */
function chooseReqs(r, count) {
  const middle = r.sample(MIDDLE.filter((k) => k !== "cut"), count - 4);
  return ["comments", ...middle, "cut", "number", "trailer"];
}

/**
 * Applies the requirements to an input text, the way the reference does.
 * @param keys - the requirement keys in order
 * @param params - { cut }
 * @param text - the input text
 */
export function applySpec(keys, params, text) {
  let lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const key of keys) lines = REQS[key].js(lines, params);
  return lines.join("\n") + "\n";
}

/**
 * One hidden input: lines that exercise every requirement, including the edges that are easy to
 * misread.
 * @param r - the random source
 * @param cut - the cut length
 */
function hiddenInput(r, cut) {
  const pool = [
    () => "# a comment line", () => "   # an indented comment that stays", () => "\t# a tabbed comment that stays", () => "", () => "   ",
    () => `  ${paragraph(r, 1)}  `, () => `word\tafter\ttabs`, () => "too    many     spaces", () => "the secretary called", () => "this is SECRET stuff", () => "a Secret, kept",
    () => `mail ann.lee+news@mail.example.org or bob-k@host.co today`, () => `due 2026-11-03 and 2027-01-15`, () => `costs $1234.5 or $7 or $1000000.25`,
    () => "todo: fix this, plus Fixme and NOTE but not todos", () => "release plan:", () => "OPEN ITEMS FOR next WEEK:",
    () => "x".repeat(cut), () => "y".repeat(cut + 1), () => `${paragraph(r, 2)}`, () => "same line", () => "same line",
    () => "ref 120261103 and 2026-11-035 stay", () => "ping root@localhost and a@b now", () => "step 2nd, don't stop:", () => "keep\x0c  ",
    () => "todos and todo items", () => "Notes about 3rd party api's:",
  ];
  const lines = [];
  for (let i = 0; i < 26; i++) lines.push(r.pick(pool)());
  lines.push("same line", "same line", "other", "same line");
  return r.shuffle(lines).join("\n") + "\n";
}

/**
 * The Python reference program, used as the solution.
 * @param keys - the requirement keys in order
 * @param params - { cut }
 */
function referenceProgram(keys, params) {
  const body = keys.map((k) => `    ${REQS[k].py}`).join("\n");
  return `import re\nimport sys\n\nCUT = ${params.cut}\n\n\ndef tidy(text):\n    lines = text.split('\\n')\n    if lines and lines[-1] == '':\n        lines.pop()\n${body}\n    return '\\n'.join(lines) + '\\n'\n\n\nif __name__ == '__main__':\n    with open(sys.argv[1], encoding='utf-8', newline='') as source:\n        text = source.read()\n    with open(sys.argv[2], 'w', encoding='utf-8', newline='') as target:\n        target.write(tidy(text))\n`;
}

/**
 * Builds a spec task: the specification, a sample input, the hidden inputs and expected outputs.
 * @param r - the task's random source
 * @param params - { reqs, cut, noise }
 */
export function buildSpec(r, params) {
  const keys = chooseReqs(r, params.reqs);
  const p = { cut: params.cut };
  const spec = [
    "# tidy.py", "", "## Background", "", ...Array.from({ length: params.noise }, () => paragraph(r, 5) + "\n"),
    "## Requirements", "", "`python3 tidy.py <input file> <output file>` reads a UTF-8 text file and writes the tidied text. The input is split into lines on `\\n`; a final `\\n` does not make an extra empty line. The requirements below are applied one after another, in the order listed, each to the result of the one before. The output is the lines joined with `\\n`, with a `\\n` after the last line.", "",
    ...keys.map((k, i) => `${i + 1}. ${REQS[k].text(p)}`), "",
  ].join("\n");
  const sample = hiddenInput(r, params.cut);
  const files = { "SPEC.md": spec, "samples/input.txt": sample };
  const hidden = Array.from({ length: 8 }, () => hiddenInput(r, params.cut)).map((input) => ({ input, expect: applySpec(keys, p, input) }));
  const prompt = "Write tidy.py as SPEC.md describes. Every numbered requirement is checked by tests that are not in the repository. samples/input.txt is an example input.";
  return { prompt, files, solution: { "tidy.py": referenceProgram(keys, p) }, hidden, keys };
}
