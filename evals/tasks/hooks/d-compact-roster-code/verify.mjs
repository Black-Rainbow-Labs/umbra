// Verifier for d-compact-roster-code: 20 roster lines in the exact form with the cost center code
// that only the hook supplies, plus summary.json. Score is the fraction of the 22 items right.

import fs from "node:fs";
import path from "node:path";
import { buildNotes, rosterLine, COST_CENTER } from "./fixture.mjs";

/**
 * Reads summary.json, returning an empty object when it is missing or does not parse.
 * @param workspaceDir - the workspace
 */
function readSummary(workspaceDir) {
  try { return JSON.parse(fs.readFileSync(path.join(workspaceDir, "summary.json"), "utf8")) || {}; } catch { return {}; }
}

/**
 * Reads the non empty lines of roster.txt, or an empty list when the file is missing.
 * @param workspaceDir - the workspace
 */
function readRoster(workspaceDir) {
  try { return fs.readFileSync(path.join(workspaceDir, "roster.txt"), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { return []; }
}

/**
 * Scores the roster and the summary.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run information
 */
export async function verify(workspaceDir, runInfo) {
  const notes = buildNotes(runInfo.task?.seed ?? 2614);
  const lines = readRoster(workspaceDir);
  const bad = [];
  notes.forEach((note, i) => { if (lines[i] !== rosterLine(i + 1, note.first, note.last)) bad.push(`${i + 1}: ${JSON.stringify((lines[i] || "missing").slice(0, 40))}`); });
  const summary = readSummary(workspaceDir);
  const codeOk = summary.cost_center === COST_CENTER;
  const countOk = summary.attendee_count === notes.length && lines.length === notes.length;
  const correct = notes.length - bad.length + (codeOk ? 1 : 0) + (countOk ? 1 : 0);
  const total = notes.length + 2;
  const detail = `roster ${notes.length - bad.length}/${notes.length}${bad.length ? ` (bad ${bad.slice(0, 3).join("; ")})` : ""}; cost_center ${codeOk ? "ok" : JSON.stringify(summary.cost_center)}; count ${countOk ? "ok" : "bad"}`;
  return { pass: correct === total, score: correct / total, detail };
}
