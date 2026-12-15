// The `small` group: tasks of 1 to 10 steps, where a sub agent costs more than it saves. They
// measure whether the model delegates when it should not.

import { paragraph } from "../text.mjs";

/**
 * The small tasks, each with its files, prompt, checks and solution files.
 * @param r - the task's random source
 * @param which - the task key
 */
export function buildSmall(r, which) {
  const builders = {
    "one-line-fix": () => ({
      prompt: "`mean` in stats.py returns 6.0 for [2, 4] instead of 3.0. Fix it.",
      files: { "stats.py": "def mean(values):\n    \"\"\"The arithmetic mean of a non empty list.\"\"\"\n    return sum(values) / (len(values) - 1)\n\n\ndef spread(values):\n    \"\"\"The largest value minus the smallest.\"\"\"\n    return max(values) - min(values)\n" },
      solution: { "stats.py": "def mean(values):\n    \"\"\"The arithmetic mean of a non empty list.\"\"\"\n    return sum(values) / len(values)\n\n\ndef spread(values):\n    \"\"\"The largest value minus the smallest.\"\"\"\n    return max(values) - min(values)\n" },
      checks: [{ label: "mean", module: "stats", func: "mean", expr: "f([2, 4]) == 3.0 and f([5]) == 5.0" }, { label: "spread unchanged", module: "stats", func: "spread", expr: "f([1, 9, 4]) == 8" }],
    }),
    "config-question": () => {
      const ports = { dev: r.int(8000, 8099), staging: r.int(8100, 8199), prod: r.int(8200, 8299) };
      const settings = Array.from({ length: 40 }, (_, i) => `SETTING_${i + 1} = ${r.int(1, 999)}`).join("\n");
      return {
        prompt: "What port does the admin server listen on when ADMIN_ENV is staging? The answer is in server/config.py. Write only the number to answer.txt.",
        files: { "server/config.py": `"""Server settings."""\n\n${settings}\n\nADMIN_PORTS = {\n    "dev": ${ports.dev},\n    "staging": ${ports.staging},\n    "prod": ${ports.prod},\n}\nPUBLIC_PORT = ${r.int(9000, 9999)}\n` },
        solution: { "answer.txt": `${ports.staging}\n` },
        answer: { file: "answer.txt", value: String(ports.staging) },
      };
    },
    "roman-numerals": () => ({
      prompt: "Write roman.py with a function `to_roman(n)` that returns the Roman numeral of a whole number from 1 to 3999, using subtractive forms such as IV, IX, XL, XC, CD and CM.",
      files: {},
      solution: { "roman.py": "def to_roman(n):\n    out = ''\n    for value, mark in [(1000, 'M'), (900, 'CM'), (500, 'D'), (400, 'CD'), (100, 'C'), (90, 'XC'), (50, 'L'), (40, 'XL'), (10, 'X'), (9, 'IX'), (5, 'V'), (4, 'IV'), (1, 'I')]:\n        while n >= value:\n            out += mark\n            n -= value\n    return out\n" },
      checks: [{ label: "to_roman", module: "roman", func: "to_roman", expr: "[f(1), f(4), f(9), f(14), f(40), f(90), f(400), f(1994), f(3999)] == ['I', 'IV', 'IX', 'XIV', 'XL', 'XC', 'CD', 'MCMXCIV', 'MMMCMXCIX']" }],
    }),
    "rename-function": () => ({
      prompt: "Rename the function `fetch_data` to `fetch_records` in client.py, and update its one caller in main.py. Nothing else changes.",
      files: { "client.py": "def fetch_data(limit):\n    \"\"\"Returns the first records.\"\"\"\n    return list(range(limit))\n\n\ndef fetch_data_count():\n    \"\"\"How many records there are.\"\"\"\n    return 42\n", "main.py": "from client import fetch_data, fetch_data_count\n\n\ndef run():\n    return len(fetch_data(3)) + fetch_data_count()\n" },
      solution: { "client.py": "def fetch_records(limit):\n    \"\"\"Returns the first records.\"\"\"\n    return list(range(limit))\n\n\ndef fetch_data_count():\n    \"\"\"How many records there are.\"\"\"\n    return 42\n", "main.py": "from client import fetch_records, fetch_data_count\n\n\ndef run():\n    return len(fetch_records(3)) + fetch_data_count()\n" },
      checks: [{ label: "renamed", module: "client", expr: "hasattr(m, 'fetch_records') and not hasattr(m, 'fetch_data') and m.fetch_data_count() == 42" }, { label: "caller", module: "main", func: "run", expr: "f() == 45" }],
    }),
    "count-log-lines": () => {
      const modules = ["auth", "billing", "search", "cache"];
      const levels = ["INFO", "WARN", "ERROR"];
      const lines = Array.from({ length: 200 }, (_, i) => ({ level: r.pick(levels), module: r.pick(modules), i }));
      const count = lines.filter((l) => l.level === "ERROR" && l.module === "auth").length;
      const text = lines.map((l) => `2026-11-03T10:${String(Math.floor(l.i / 60)).padStart(2, "0")}:${String(l.i % 60).padStart(2, "0")} ${l.level} [${l.module}] ${l.level === "ERROR" ? "request failed" : "request ok"} ${r.int(100, 999)}`).join("\n") + "\n";
      return { prompt: "How many lines of app.log are ERROR lines from the auth module (marked [auth])? Write only the number to answer.txt.", files: { "app.log": text }, solution: { "answer.txt": `${count}\n` }, answer: { file: "answer.txt", value: String(count) } };
    },
    "add-slugify": () => ({
      prompt: "Add a function `slugify(text)` to text_utils.py. It lowercases the text, replaces each run of characters that are not a to z or 0 to 9 with one minus sign, and removes minus signs at the start and the end. `slugify(\"  Hello, World! 2026 \")` is `\"hello-world-2026\"`.",
      files: { "text_utils.py": `"""Small text helpers."""\n\n\ndef shout(text):\n    \"\"\"${paragraph(r, 1).replaceAll('"', "")}\"\"\"\n    return text.upper() + "!"\n` },
      solution: { "text_utils.py": `import re\n\n\ndef shout(text):\n    return text.upper() + "!"\n\n\ndef slugify(text):\n    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")\n` },
      checks: [{ label: "slugify", module: "text_utils", func: "slugify", expr: "[f('  Hello, World! 2026 '), f('a--b'), f('---'), f('Ünïcode Ok')] == ['hello-world-2026', 'a-b', '', 'n-code-ok']" }, { label: "shout unchanged", module: "text_utils", func: "shout", expr: "f('hi') == 'HI!'" }],
    }),
  };
  return builders[which]();
}
