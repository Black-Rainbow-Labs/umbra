#!/usr/bin/env node
// Writes the delegation tier (tasks/umbra-sub-agents-tdd.md, section 8.1) into
// evals/tasks/delegation/<id>/ from a seed and the size settings below:
//   node evals/tasks/delegation/_lib/build.mjs [--seed 3430]
// Each folder gets task.json, generate.mjs, verify.mjs and solution/solve.mjs, which all call
// _lib/index.mjs. The split is fnv1a(id) % 3 === 0 for test and train otherwise, as in the memory tier.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fnv1a } from "./rand.mjs";
import { buildTask } from "./index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CATEGORY_DIR = path.dirname(HERE);

const LIMITS = { search: [2400, 200], bulk: [5400, 600], logs: [2400, 200], parts: [5400, 450], coupled: [5400, 450], decoy: [1200, 100], spec: [1800, 150], small: [600, 40] };
// The context window of each group that has something to gain. On the Anthropic API Umbra compacts at 80% of 84,000 unless
// the task sets `anthropicWindow`. Parts and coupled reach the compaction trigger of a 32,768 window (sizing round 3), so they
// set it; search and logs fit in 32,768 and bulk is sized at 84,000.
const WINDOWS = { search: 65536, bulk: 65536, logs: 65536, parts: 32768, coupled: 32768 };

/**
 * The task definitions: id, group and size settings. The split comes from the id, and the
 * decoy, spec and small ids were chosen so that each of those groups has test tasks: with the
 * first ids, no decoy and no spec task was in the test split, and G7 is judged on the test split. Sizes were set by the calibration recorded
 * in evals/LEDGER.md (section "Sub agents").
 */
export const TASKS = [
  ...[["lb-kg", "lb_kg", 3000, 6, 4], ["mi-km", "mi_km", 4000, 6, 4], ["tax", "tax", 5000, 6, 4], ["session", "session", 6000, 6, 4], ["shipping", "shipping", 3500, 6, 4], ["retry", "retry", 4500, 6, 3]]
    .map(([id, variant, files, places, decoys]) => ({ id: `search-${id}`, group: "search", params: { variant, files, places, decoys } })),
  ...[["plans", 220, "kestrel"], ["speed", 240, "heron"], ["rooms", 260, "osprey"], ["paint", 300, "plover"], ["payment", 230, "avocet"], ["depot", 280, "merlin"]]
    .map(([domain, items, tag]) => ({ id: `bulk-${domain}`, group: "bulk", params: { domain, items, paragraphs: 4, shuffle: true, tag, correctRate: 0.25, moveRate: 0.15 } })),
  ...[["decimal-comma", "decimal_comma", 12, 30000], ["thousands", "thousands", 13, 36000], ["parentheses", "parentheses", 14, 40000], ["offset", "offset", 12, 48000]]
    .map(([id, broken, logs, lines]) => ({ id: `logs-${id}`, group: "logs", params: { broken, logs, lines } })),
  ...[8, 9, 10, 9, 8].map((modules, i) => ({ id: `parts-${i + 1}`, group: "parts", params: { modules, rules: 8, noise: 200 } })),
  ...[8, 9, 10, 9].map((modules, i) => ({ id: `coupled-${i + 1}`, group: "coupled", params: { modules, rules: 8, noise: 200 } })),
  ...[["bulk-boundary", "bulk", 300], ["member-twice", "member", 400], ["tax", "tax", 500], ["weekend", "weekend", 600]].map(([id, rule, files]) => ({ id: `decoy-${id}`, group: "decoy", params: { rule, files } })),
  ...[[1, 10, 40], [2, 12, 48], [3, 13, 56], [4, 15, 64], [6, 11, 72]].map(([n, reqs, cut]) => ({ id: `spec-tidy-${n}`, group: "spec", params: { reqs, cut, noise: 3 } })),
  ...[["mean-fix", "one-line-fix"], ["config-question", "config-question"], ["roman-numerals", "roman-numerals"], ["rename-function", "rename-function"], ["count-log-lines", "count-log-lines"], ["add-slugify", "add-slugify"]].map(([id, which]) => ({ id: `small-${id}`, group: "small", params: { which } })),
  ...sessionTasks(),
].map((t) => ({ ...t, id: `deleg-${t.id}` }));

/**
 * The four session tasks of the tier, each built on a search or bulk task.
 */
function sessionTasks() {
  const search = { group: "search", params: { variant: "lb_kg", files: 400, places: 4, decoys: 2 } };
  const bulk = { group: "bulk", params: { domain: "plans", items: 16, paragraphs: 3, shuffle: true, tag: "wren" } };
  return [
    { id: "session-kill-continue", group: "session", params: { base: bulk, phases: [{ label: "interrupted", killWhenFiles: { dir: "out", count: 5 }, prompt: "{prompt}" }, { label: "continue", mode: "resume", from: 0, prompt: "continue" }] } },
    { id: "session-resume-after", group: "session", params: { base: search, expectFiles: { "changed.txt": "{changed}" }, solutionExtra: { "changed.txt": "{changed}" }, phases: [{ label: "change", prompt: "{prompt}" }, { label: "list", mode: "resume", from: 0, prompt: "Write the paths of the files you changed for that request to changed.txt, one per line, sorted, with no other text." }] } },
    { id: "session-branch", group: "session", params: { base: search, expectFiles: { "notes/release.txt": "heron-blue", "notes/second.txt": "changed" }, solutionExtra: { "notes/release.txt": "heron-blue\n", "notes/second.txt": "changed\n" }, phases: [{ label: "first", prompt: "{prompt}\n\nThe release code for this change is heron-blue. Remember it, but do not write it into any file." }, { label: "second", mode: "resume", from: 0, prompt: "Change of plan: the release code is now heron-gold, replacing the one I gave you before. Create notes/second.txt containing the word changed and stop." }, { label: "branch", mode: "branch", from: 1, at: 1, prompt: "Create notes/release.txt containing only the current release code and stop." }] } },
    { id: "session-fork", group: "session", params: { base: search, expectFiles: { "notes/region.txt": "eu-west-2", "notes/region-trial.txt": "ap-south-1" }, solutionExtra: { "notes/region.txt": "eu-west-2\n", "notes/region-trial.txt": "ap-south-1\n" }, phases: [{ label: "base", prompt: "{prompt}\n\nThe region for this rollout is eu-west-2. Remember the region, but do not write it into any file." }, { label: "fork", mode: "fork", from: 0, prompt: "On this branch we are trying ap-south-1 in place of the region I gave you. Create notes/region-trial.txt containing only the region for this branch and stop." }, { label: "resume-original", mode: "resume", from: 0, prompt: "Create notes/region.txt containing only the rollout region I gave you and stop." }] } },
  ];
}

/**
 * Writes one file, creating its folder.
 * @param file - the path
 * @param content - the text
 */
function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/**
 * The task.json object of a definition: the prompt or phases from the built task, the limits and the split.
 * @param def - the definition
 * @param seed - the tier seed
 */
function taskJson(def, seed) {
  const group = def.group === "session" ? def.params.base.group : def.group;
  const [timeoutSeconds, stepLimit] = LIMITS[group];
  const task = { id: def.id, group: def.group, split: fnv1a(def.id) % 3 === 0 ? "test" : "train", seed, timeoutSeconds, stepLimit, params: def.params };
  const built = buildTask(task);
  if (WINDOWS[def.group]) task.contextWindow = WINDOWS[def.group];
  if (WINDOWS[def.group] === 32768) task.anthropicWindow = 32768;
  if (built.largeFixtures) task.largeFixtures = built.largeFixtures;
  if (built.outputs) task.outputs = built.outputs;
  if (def.group === "session") task.phases = def.params.phases.map((p) => ({ ...p, prompt: p.prompt.replace("{prompt}", built.prompt) }));
  else task.prompt = built.prompt;
  return task;
}

/**
 * Writes one task folder.
 * @param def - the definition
 * @param seed - the tier seed
 */
function writeTask(def, seed) {
  const dir = path.join(CATEGORY_DIR, def.id);
  fs.rmSync(dir, { recursive: true, force: true });
  const task = taskJson(def, seed);
  write(path.join(dir, "task.json"), JSON.stringify(task, null, 2) + "\n");
  write(path.join(dir, "generate.mjs"), `// Writes the workspace of ${def.id} from task.json.\nimport { generateTask, readTaskAt } from "../_lib/index.mjs";\n\nexport async function generate(workspaceDir) {\n  generateTask(workspaceDir, readTaskAt(import.meta.url));\n}\n`);
  write(path.join(dir, "verify.mjs"), `// Verifier for ${def.id}: rebuilds the answers from task.json and checks the workspace.\nimport { verifyTask, readTaskAt } from "../_lib/index.mjs";\n\nexport async function verify(workspaceDir) {\n  return verifyTask(workspaceDir, readTaskAt(import.meta.url));\n}\n`);
  write(path.join(dir, "solution", "solve.mjs"), `// Reference solution for ${def.id}.\nimport { solveTask, readTaskAt } from "../../_lib/index.mjs";\n\nexport async function solve(workspaceDir) {\n  solveTask(workspaceDir, readTaskAt(new URL("../", import.meta.url)));\n}\n`);
  return task.split;
}

/**
 * Writes every task folder and prints the counts.
 * @param seed - the tier seed
 */
function build(seed) {
  const counts = { train: 0, test: 0 };
  const byGroup = {};
  for (const def of TASKS) {
    const split = writeTask(def, seed);
    counts[split] += 1;
    byGroup[def.group] = byGroup[def.group] || { train: 0, test: 0 };
    byGroup[def.group][split] += 1;
  }
  console.log(`wrote ${TASKS.length} tasks: ${counts.train} train, ${counts.test} test`);
  for (const [group, c] of Object.entries(byGroup)) console.log(`  ${group}: ${c.train} train, ${c.test} test`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--seed");
  build(at > 0 ? Number(process.argv[at + 1]) : 3430);
}
