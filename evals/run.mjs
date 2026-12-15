#!/usr/bin/env node
// Entry point of the Umbra vs pi eval suite. See evals/README.md.

import { parseArgs, listFlag } from "./src/utils/args.mjs";
import { runEval, freezeHistories } from "./src/services/runnerService.mjs";
import { runSelftest } from "./src/services/selftestService.mjs";
import { writeReport } from "./src/services/scorecardService.mjs";
import { runProxyCheck } from "./src/services/proxyCheckService.mjs";
import { writeProfile } from "./src/services/profileService.mjs";
import { runDir } from "./src/repositories/runRepository.mjs";
import { writeExpected } from "./src/services/expectedService.mjs";
import { writePrediction } from "./src/services/predictService.mjs";
import { runRetrieval } from "./src/services/memoryRetrieval.mjs";
import { runBlockScore, runFixtureScore } from "./src/services/memoryBlockScore.mjs";
import { writeMemoryReport } from "./src/services/memoryReport.mjs";
import { writeClimbRound } from "./src/services/memoryClimb.mjs";
import { runLongMemEval } from "./src/services/longMemEval.mjs";
import { rescoreRun } from "./src/services/memoryRescore.mjs";
import { runConformance } from "./src/services/conformanceService.mjs";
import { runHookbench, AGENTS as HOOKBENCH_AGENTS, ARMS as HOOKBENCH_ARMS } from "./src/services/hookbenchService.mjs";

// Every Umbra the evals start inherits these, so no eval run sends usage statistics.
process.env.UMBRA_EVAL = "1";
process.env.UMBRA_TELEMETRY = "off";

const USAGE = `usage:
  node evals/run.mjs run --agents umbra,pi --reps 1 [--tasks id,id] [--category x] [--run-id name] [--hooks on|off]
  node evals/run.mjs selftest [--tasks id,id] [--category x]
  node evals/run.mjs report <run id> [--compare <other run id>] [--ref <pi reference run id>] [--zero-band-ref <pi run id>]
  node evals/run.mjs report --pool <run id>,<run id> [--ref <pi reference run id>] [--zero-band-ref <pi run id>]
  node evals/run.mjs profile <run id> [--ref <pi reference run id>]
  node evals/run.mjs profile --pool <run id>,<run id> [--ref <pi reference run id>]
  node evals/run.mjs expected <run id>,<run id>,... [--arm <run id>]
  node evals/run.mjs predict <run id>,<run id>,... [--ref <pi reference run id>] [--zero-band-ref <pi run id>] [--draws N] [--prior F]
  node evals/run.mjs proxycheck [--run <run id>]
  EVAL_UPSTREAM=anthropic node evals/run.mjs cacheprobe [--run-id name]
  node evals/run.mjs freeze [--freeze-id f1] [--tasks id,id]
  node evals/run.mjs memreport <run id> [--off <run id>] [--oracle <run id>] [--split train|test]
  node evals/run.mjs climbrecord <run id> --flow <dir> --round <baseline|vN> --change <text> [--layer 1]
  node evals/run.mjs rescore <run id>
  node evals/run.mjs conformance [--agents umbra,claudecode,pi] [--group g] [--scenario id] [--run-id name]
  node evals/run.mjs hookbench [--agents umbra,umbra-base,claudecode,pi] [--arms none,oneshot-native,oneshot-node,persistent,five,nomatch] [--reps 5] [--run-id name]
  node evals/run.mjs longmemeval [--questions 100] [--k 10] [--run-id name]
  node evals/run.mjs retrieval [--freeze-id f1] [--arm on|distractors-N] [--split train|test] [--run-id name]
  node evals/run.mjs blockscore <empty run> <full run> [--split train|test] [--config file.toml] [--label name]
  node evals/run.mjs fixturescore <fixture set> [--split train|test] [--config file.toml] [--label name]`;

/**
 * Makes a run id from the current time when none is given.
 */
function defaultRunId() {
  return `run-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
}

/**
 * Dispatches the command named on the command line.
 * @param argv - process.argv without the node and script paths
 */
async function main(argv) {
  const { command, positional, flags } = parseArgs(argv);
  if (command === "run") {
    const agents = listFlag(flags.agents) || ["umbra", "pi"];
    if (flags.hooks && !["on", "off"].includes(flags.hooks)) throw new Error("--hooks takes on or off");
    process.env.EVAL_HOOKS = flags.hooks || process.env.EVAL_HOOKS || "off";
    await runEval({ agents, reps: Number(flags.reps || 1), taskIds: listFlag(flags.tasks), category: flags.category || null, runId: flags["run-id"] || defaultRunId(), parallel: Number(flags.parallel || 1) });
    return 0;
  }
  if (command === "conformance") {
    await runConformance({ agents: listFlag(flags.agents) || ["umbra", "claudecode", "pi"], group: flags.group || null, scenarioId: flags.scenario || null, runId: flags["run-id"] || defaultRunId() });
    return 0;
  }
  if (command === "hookbench") {
    await runHookbench({ agents: listFlag(flags.agents) || HOOKBENCH_AGENTS, arms: listFlag(flags.arms) || HOOKBENCH_ARMS, reps: Number(flags.reps || 5), runId: flags["run-id"] || defaultRunId() });
    return 0;
  }
  if (command === "freeze") {
    await freezeHistories({ taskIds: listFlag(flags.tasks), category: flags.category || "memory", freezeId: flags["freeze-id"] || "f1" });
    return 0;
  }
  if (command === "memreport" && positional[0]) {
    console.log(writeMemoryReport({ runId: positional[0], offRunId: flags.off || null, oracleRunId: flags.oracle || null, split: flags.split || null }));
    return 0;
  }
  if (command === "climbrecord" && positional[0]) {
    console.log(writeClimbRound({ runId: positional[0], flow: flags.flow, round: flags.round, change: flags.change || "", layer: flags.layer ? String(flags.layer) : "2" }));
    return 0;
  }
  if (command === "rescore" && positional[0]) {
    await rescoreRun(positional[0]);
    return 0;
  }
  if (command === "longmemeval") {
    runLongMemEval({ questions: Number(flags.questions || 100), k: Number(flags.k || 10), runId: flags["run-id"] || defaultRunId() });
    return 0;
  }
  if (command === "blockscore" && positional[1]) {
    const { loadAllTasks } = await import("./src/repositories/taskRepository.mjs");
    const { RUNS_DIR } = await import("./src/repositories/runRepository.mjs");
    const { UMBRA_BIN } = await import("./agents/umbra.mjs");
    const tasks = loadAllTasks().filter((t) => t.category === "memory" && !t.dropped);
    const result = runBlockScore({ emptyRun: positional[0], fullRun: positional[1], split: flags.split || null, overrides: flags.config || null, label: flags.label || "blocks", umbraBin: UMBRA_BIN, tasks, runsDir: RUNS_DIR });
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  if (command === "fixturescore" && positional[0]) {
    const { loadAllTasks } = await import("./src/repositories/taskRepository.mjs");
    const { RUNS_DIR } = await import("./src/repositories/runRepository.mjs");
    const umbra = await import("./agents/umbra.mjs");
    const memory = await import("./src/services/memoryCell.mjs");
    const { UPSTREAM } = await import("./src/utils/config.mjs");
    const tasks = loadAllTasks().filter((t) => t.category === "memory" && !t.dropped);
    const model = process.env.EVAL_MODEL_NAME || "ninfer-qwen3.8-27b-coletti-v9";
    const writeConfig = (home) => umbra.writeHomeConfig({ homeDir: home, model, proxyBaseUrl: `http://${UPSTREAM.host}:${UPSTREAM.port}`, contextWindow: null, memoryLines: memory.armConfigLines("on") });
    const result = await runFixtureScore({ label: positional[0], split: flags.split || null, overrides: flags.config || null, umbraBin: umbra.UMBRA_BIN, tasks, runsDir: RUNS_DIR, writeConfig, configLines: umbra.armSettings(), scoreLabel: flags.label || positional[0] });
    console.log(JSON.stringify(result.summary, null, 2));
    return 0;
  }
  if (command === "retrieval") {
    runRetrieval({ freezeId: flags["freeze-id"] || "f1", arm: flags.arm || "on", split: flags.split || null, runId: flags["run-id"] || defaultRunId() });
    return 0;
  }
  if (command === "selftest") return (await runSelftest({ taskIds: listFlag(flags.tasks), category: flags.category || null })) ? 0 : 1;
  if (command === "profile" && (positional[0] || listFlag(flags.pool))) {
    const pool = listFlag(flags.pool);
    console.log(pool ? writeProfile(pool, flags.ref || null, runDir(`pool-${pool.join("+")}`)) : writeProfile(positional[0], flags.ref || null, runDir(positional[0])));
    return 0;
  }
  if (command === "expected" && positional[0]) {
    console.log(writeExpected(listFlag(positional[0]), flags.arm || null));
    return 0;
  }
  if (command === "predict" && positional[0]) {
    console.log(writePrediction(listFlag(positional[0]), { referenceRunId: flags.ref || null, zeroBandRunId: flags["zero-band-ref"] || null, draws: Number(flags.draws) || 300, prior: flags.prior === undefined ? 0.5 : Number(flags.prior) }));
    return 0;
  }
  if (command === "armdiff" && positional[1]) {
    const { writeArmDiff } = await import("./src/services/armDiffService.mjs");
    console.log(writeArmDiff(positional[0], positional[1], listFlag(flags.tasks)));
    return 0;
  }
  if (command === "cacheprobe") {
    const { runCacheProbe } = await import("./src/services/cacheProbe.mjs");
    console.log(await runCacheProbe(flags["run-id"] || defaultRunId()));
    return 0;
  }
  if (command === "proxycheck") return (await runProxyCheck(flags.run || null)) ? 0 : 1;
  if (command === "report" && (positional[0] || listFlag(flags.pool))) {
    console.log(writeReport(listFlag(flags.pool) || positional[0], flags.compare || null, flags.ref || null, flags["zero-band-ref"] || null, flags["reference-agent"] || null));
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(error.stack || error); process.exitCode = 1; });
