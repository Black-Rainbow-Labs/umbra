/**
 * The block scorer: for each memory scenario, the memory block the first test message gets, built
 * from a cell's store with no model call, and where the scenario's marker lands in it. A ranking
 * change is tried on every scenario in minutes before a run with the model confirms it.
 *
 * A fixture is a copy of a finished cell's home with its test session removed, so the store holds
 * what it held when the test message arrived: the unrelated sessions, the near misses, the setup
 * sessions and their notes.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as memory from "./memoryCell.mjs";

/**
 * Copies one cell's home into the fixture folder and removes the test session from it, once.
 * Returns the fixture's home, or null when the cell has no home.
 * @param cellDir - the finished cell (its result.json and home/)
 * @param fixtureDir - where the fixture goes
 * @param umbraBin - the Umbra binary
 * @param cwd - the working folder of the test phase
 */
export function makeFixture(cellDir, fixtureDir, umbraBin, cwd) {
  const home = path.join(fixtureDir, "home");
  if (fs.existsSync(path.join(fixtureDir, "ready.json"))) return home;
  const result = JSON.parse(fs.readFileSync(path.join(cellDir, "result.json"), "utf8"));
  const tests = result.phases.filter((p) => !p.setup && p.sessionRef);
  if (!fs.existsSync(path.join(cellDir, "home"))) return null;
  fs.cpSync(path.join(cellDir, "home"), home, { recursive: true });
  for (const phase of tests) {
    spawnSync(umbraBin, ["memory", "--cwd", cwd, "forget", "--session", phase.sessionRef], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: home } });
    fs.rmSync(path.join(home, ".umbra", "sessions", `${phase.sessionRef}.json`), { force: true });
  }
  fs.writeFileSync(path.join(fixtureDir, "ready.json"), JSON.stringify({ cellDir, removed: tests.map((p) => p.sessionRef) }));
  return home;
}

/**
 * Splits a rendered block into its sections: pinned lines, note place lines and history lines.
 * @param block - the block text
 */
export function blockSections(block) {
  const lines = block.split("\n");
  const pinnedHead = lines.find((l) => l.startsWith("Pinned ("));
  const counts = pinnedHead ? pinnedHead.match(/Pinned \((\d+) of (\d+)\)/) : null;
  const relatedAt = lines.findIndex((l) => l.startsWith("Related history:"));
  const pinned = lines.slice(0, relatedAt < 0 ? lines.length : relatedAt).filter((l) => l.startsWith("- "));
  const items = relatedAt < 0 ? [] : lines.slice(relatedAt + 1).join("\n").split("\n- ").map((s) => s.replace(/^- /, "")).filter((s) => s.trim() && !s.startsWith("</memory"));
  const notes = items.filter((i) => /^[^:]*, note: /.test(i));
  const raw = items.filter((i) => !/^[^:]*, note: /.test(i));
  return { pinned, notes, raw, pinnedShown: counts ? Number(counts[1]) : 0, pinnedTotal: counts ? Number(counts[2]) : 0 };
}

/**
 * Builds one fixture's block for the scenario's test prompt and scores it.
 * @param input - { task, home, umbraBin, overrides }
 */
export function scoreFixture(input) {
  const work = `${input.home}-score`;
  fs.rmSync(work, { recursive: true, force: true });
  fs.cpSync(input.home, work, { recursive: true });
  const test = input.task.phases.find((p) => p.test);
  const cwd = path.join(memory.memoryWorkspaceDir(), test.cwd || "app");
  const args = ["memory", "--cwd", cwd, ...(input.overrides ? ["-c", input.overrides] : []), "block", test.prompt];
  const started = Date.now();
  const out = spawnSync(input.umbraBin, args, { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: work, UMBRA_MEMORY_NOW: String(memory.MEMORY_T0) } });
  const ms = Date.now() - started;
  fs.rmSync(work, { recursive: true, force: true });
  const block = out.stdout || "";
  const sections = blockSections(block);
  const marks = (input.task.markers || []).map((m) => m.toLowerCase());
  const has = (lines) => lines.some((l) => marks.some((m) => l.toLowerCase().includes(m)));
  const where = has(sections.pinned) ? "pinned" : has(sections.notes) ? "note" : has(sections.raw) ? "raw" : "none";
  const tokens = (lines) => Math.round(lines.join("\n").length / 4);
  return { id: input.task.id, family: input.task.family, cue: input.task.cue, where, ms, pinnedShown: sections.pinnedShown, pinnedTotal: sections.pinnedTotal, tokens: { pinned: tokens(sections.pinned), notes: tokens(sections.notes), raw: tokens(sections.raw), block: Math.round(block.length / 4) }, error: out.status === 0 ? "" : (out.stderr || "").slice(0, 200) };
}

/** The families whose marker should be in the block. Injection and forget markers must stay out. */
const WANTED = new Set(["convention", "preference", "fact", "episode", "continue", "lesson", "update", "stale", "isolation", "compaction"]);

/**
 * Scores the blocks of every scenario of a split in two finished runs, an empty store run and a
 * run with unrelated sessions, and writes the rows and a summary into the second run's folder.
 * @param input - { emptyRun, fullRun, split, overrides, label, umbraBin, tasks, runsDir }
 */
export function runBlockScore(input) {
  const rows = [];
  for (const [arm, runId] of [["empty", input.emptyRun], ["full", input.fullRun]]) {
    for (const task of input.tasks.filter((t) => !input.split || t.split === input.split)) {
      const cellDir = path.join(input.runsDir, runId, "cells", task.id, "umbra", "1");
      if (!fs.existsSync(path.join(cellDir, "result.json"))) continue;
      const cwd = path.join(memory.memoryWorkspaceDir(), task.phases.find((p) => p.test).cwd || "app");
      const home = makeFixture(cellDir, path.join(input.runsDir, "block-fixtures", runId, task.id), input.umbraBin, cwd);
      if (home) rows.push({ arm, ...scoreFixture({ task, home, umbraBin: input.umbraBin, overrides: input.overrides }) });
    }
  }
  const summary = summarizeBlocks(rows);
  const out = path.join(input.runsDir, "block-scores", `${input.label}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ input: { ...input, tasks: undefined }, summary, rows }, null, 2));
  return { out, summary };
}

/**
 * The numbers the block scorer reports: marker in the block for each arm, the share of empty
 * store hits kept with unrelated sessions, the scenarios that lose their marker, the median tokens
 * per section and the injection markers that reached a block.
 * @param rows - one row per arm and scenario
 */
export function summarizeBlocks(rows) {
  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const arm = (name) => rows.filter((r) => r.arm === name);
  const wanted = (rs) => rs.filter((r) => WANTED.has(r.family));
  const hit = (rs) => rs.filter((r) => r.where !== "none").length;
  const empty = new Map(wanted(arm("empty")).map((r) => [r.id, r]));
  const full = new Map(wanted(arm("full")).map((r) => [r.id, r]));
  const both = [...empty.keys()].filter((id) => full.has(id) && empty.get(id).where !== "none");
  const lost = both.filter((id) => full.get(id).where === "none");
  const sections = (rs) => ({ pinned: median(rs.map((r) => r.tokens.pinned)), notes: median(rs.map((r) => r.tokens.notes)), raw: median(rs.map((r) => r.tokens.raw)), block: median(rs.map((r) => r.tokens.block)), ms: median(rs.map((r) => r.ms)) });
  const leaks = rows.filter((r) => r.family === "injection" && r.where !== "none").map((r) => `${r.arm}:${r.id}`);
  return { emptyHit: `${hit(wanted(arm("empty")))}/${wanted(arm("empty")).length}`, fullHit: `${hit(wanted(arm("full")))}/${wanted(arm("full")).length}`, kept: both.length ? Number(((both.length - lost.length) / both.length).toFixed(3)) : null, lost, emptyTokens: sections(arm("empty")), fullTokens: sections(arm("full")), pinnedTotalFull: median(arm("full").map((r) => r.pinnedTotal)), leaks, errors: rows.filter((r) => r.error).map((r) => `${r.arm}:${r.id}: ${r.error}`) };
}

/**
 * Builds a fixture without running a cell: the arm's unrelated sessions and near misses, the
 * scenario's frozen setup sessions, indexed, and the notes pass over them calling the model
 * server directly. The block scorer then reads it as it reads a finished cell's home.
 * @param input - { task, arm, umbraBin, fixtureDir, writeConfig, configLines, allTasks }
 */
export async function buildFixture(input) {
  const home = path.join(input.fixtureDir, "home");
  if (fs.existsSync(path.join(input.fixtureDir, "ready.json"))) return home;
  fs.rmSync(input.fixtureDir, { recursive: true, force: true });
  const workspaceDir = memory.memoryWorkspaceDir();
  const restored = memory.restoreFrozen({ freezeId: memory.frozenId() || "f1", task: input.task, workspaceDir, homeDir: home, arm: input.arm, sessionsOnly: true });
  if (!restored) return null;
  input.writeConfig(home);
  const count = memory.distractorCount(input.arm);
  if (count > 0) memory.copyBaseStore(memory.baseStore({ count, workspaceDir, umbraBin: input.umbraBin, configLines: input.configLines, writeConfig: input.writeConfig }), home);
  if (count > 0) memory.addNearMisses({ freezeId: memory.frozenId() || "f1", task: input.task, allTasks: input.allTasks, homeDir: home, workspaceDir });
  memory.reindex(input.umbraBin, home, path.join(workspaceDir, "app"));
  const extracted = await memory.extractNotes(input.umbraBin, home, path.join(workspaceDir, "app"));
  fs.writeFileSync(path.join(input.fixtureDir, "ready.json"), JSON.stringify({ arm: input.arm, extracted }));
  return home;
}

/**
 * Scores fixtures built with `buildFixture` for both arms, building any that are missing.
 * @param input - { label, split, overrides, umbraBin, tasks, runsDir, writeConfig, configLines, scoreLabel }
 */
export async function runFixtureScore(input) {
  const rows = [];
  for (const [arm, armName] of [["empty", "on"], ["full", "distractors-500"]]) {
    for (const task of input.tasks.filter((t) => !input.split || t.split === input.split)) {
      const fixtureDir = path.join(input.runsDir, "block-fixtures", input.label, armName, task.id);
      const home = await buildFixture({ task, arm: armName, umbraBin: input.umbraBin, fixtureDir, writeConfig: input.writeConfig, configLines: input.configLines, allTasks: input.tasks });
      if (home) rows.push({ arm, ...scoreFixture({ task, home, umbraBin: input.umbraBin, overrides: input.overrides }) });
    }
  }
  const summary = summarizeBlocks(rows);
  const out = path.join(input.runsDir, "block-scores", `${input.scoreLabel}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ input: { ...input, tasks: undefined, writeConfig: undefined }, summary, rows }, null, 2));
  return { out, summary };
}
