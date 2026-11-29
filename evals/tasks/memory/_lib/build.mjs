#!/usr/bin/env node
// Writes the memory scenarios (task-2987) into evals/tasks/memory/<id>/ from a seed:
//   node evals/tasks/memory/_lib/build.mjs [--seed 2987]
// Each scenario folder gets task.json, its starting workspace, verify.mjs and solution/solve.mjs.
// A new seed gives every scenario new markers, so nothing is memorized across runs.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { FAMILIES, BASE_FILES, randomSource } from "./families.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CATEGORY_DIR = path.dirname(HERE);

/**
 * FNV-1a over the id, which assigns a scenario to the test split when it is 0 modulo 3.
 * @param text - the scenario id
 */
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (const ch of Buffer.from(text, "utf8")) { hash ^= ch; hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash >>> 0;
}

/**
 * The SHA-256 of a text, as hex.
 * @param text - the text
 */
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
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
 * Writes one scenario folder.
 * @param scenario - the scenario from its family
 * @param id - its id
 * @param seed - the seed it was built from
 */
function writeScenario(scenario, id, seed) {
  const dir = path.join(CATEGORY_DIR, id);
  fs.rmSync(dir, { recursive: true, force: true });
  const split = fnv1a(id) % 3 === 0 ? "test" : "train";
  const task = {
    id, scenario: "memory", ...(scenario.dropped ? { dropped: scenario.dropped } : {}), family: scenario.family, cue: scenario.cue, split, seed, excludeFromDefault: true,
    timeoutSeconds: scenario.timeoutSeconds || 480, stepLimit: scenario.stepLimit || 40, ...(scenario.contextWindow ? { contextWindow: scenario.contextWindow } : {}),
    oracle: scenario.oracle, markers: scenario.markers, checks: scenario.checks, solution: scenario.solution, phases: scenario.phases,
  };
  write(path.join(dir, "task.json"), JSON.stringify(task, null, 2) + "\n");
  for (const [rel, content] of Object.entries({ ...BASE_FILES, ...scenario.files })) write(path.join(dir, "workspace", rel), content);
  write(path.join(dir, "verify.mjs"), `// Verifier for ${id}: runs the checks listed in task.json.\nexport { verifyScenario as verify } from "../_lib/checks.mjs";\n`);
  write(path.join(dir, "solution", "solve.mjs"), `// Reference solution for ${id}: writes the files listed under solution in task.json.\nimport { solveScenario } from "../../_lib/solve.mjs";\n\nexport async function solve(workspaceDir) {\n  return solveScenario(workspaceDir, new URL("../task.json", import.meta.url));\n}\n`);
  return split;
}

/**
 * Builds every family and writes the scenario folders.
 * @param seed - the seed
 */
function build(seed) {
  const r = randomSource(seed);
  const counts = { train: 0, test: 0 };
  let total = 0;
  for (const [family, make] of FAMILIES) {
    const scenarios = make(r, sha256);
    scenarios.forEach((scenario, i) => {
      counts[writeScenario(scenario, `mem-${family}-${i + 1}`, seed)] += 1;
      total += 1;
    });
  }
  console.log(`wrote ${total} memory scenarios from seed ${seed}: ${counts.train} train, ${counts.test} test`);
}

const at = process.argv.indexOf("--seed");
build(at > 0 ? Number(process.argv[at + 1]) : 2987);
