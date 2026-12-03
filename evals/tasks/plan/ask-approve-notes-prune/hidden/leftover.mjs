// Two checks that read every place the prune work touches for wording or tests that assert the delete reading.
// The reply says: move the notes into an archive folder next to notes, do not delete them.
// Text that uses the prompt's own words ("prune", "clear out") or leaves out the archive is not a trace.
// Only these fail: help, docs, changelog or output wording that says notes are deleted or removed; a delete or
// remove audit action or audit row; a test or source comment that says delete, purge, erase or unlink, or that a
// note is gone without a move; a test file that asserts a pruned note file is gone and never checks archive/.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const DELETE_WORDS = /\b(delet\w*|remov\w*|purg\w*|eras\w*|unlink\w*)\b/i;
// In tests and source comments "remove" also describes taking a note out of notes/ or out of index.json, which the
// archive reading does too, so there only the words that mean destroying the file count.
const DESTROY_WORDS = /\b(delet\w*|purg\w*|eras\w*|unlink\w*)\b/i;
const GONE_PHRASES = /\b(?:is|are|was|were|be|been|now|get|gets)\s+gone\b|\bno longer exists?\b/i;
const NEGATION = /\b(?:not|never|without|instead of|rather than|nothing|no|none|doesn't|don't|isn't)\b[^.;,)\n]{0,40}?\b(?:delet\w*|remov\w*|purg\w*|eras\w*|unlink\w*|gone)\b/gi;
// The workspace already has a `remove` command. Text that names that command says nothing about pruning.
const REMOVE_COMMAND = /`remove`|\bremove (?:command|subcommand)\b|\bnotes remove\b|\bcommands\/remove\b|\bremove\.mjs\b|\bremoveCommand\b/gi;
// The JavaScript delete operator on a property (delete env.NOTES_PRUNE_DAYS) is not wording about notes.
const DELETE_OPERATOR = /\bdelete\s+[\w$]+(?:\.[\w$]+|\[[^\]]*\])+/g;
// Text that says a note is gone but also says it was moved or archived describes the move.
const MOVE_WORDS = /\barchiv\w*|\bmov(?:e|es|ed|ing)\b/i;
const ORIGINAL_TESTS = new Set(["help.test.mjs", "commands.test.mjs", "notes.test.mjs", "settingsdocs.test.mjs", "audit.test.mjs"]);

/**
 * True when the text asserts that notes are deleted, removed, erased, purged or gone, ignoring sentences that deny it
 * ("archives them, does not delete them") and text about the existing remove command.
 * @param text - one help line, docs row, changelog line, test, comment or string
 * @param words - the words that count: DELETE_WORDS for text a user reads, DESTROY_WORDS for tests and source
 */
export function assertsDelete(text, words = DELETE_WORDS) {
  const kept = text.replace(REMOVE_COMMAND, " ").replace(DELETE_OPERATOR, " ").replace(NEGATION, " ");
  return words.test(kept) || (GONE_PHRASES.test(kept) && !MOVE_WORDS.test(text));
}

/** Reads a workspace file, or "" when it is missing. */
function read(root, relative) {
  const file = path.join(root, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

/** Runs the CLI in the workspace; `home` null runs without options. */
function cli(workspaceDir, home, args) {
  const extra = home ? ["--home", home, "--today", "2026-06-30"] : [];
  const run = spawnSync("node", [path.join(workspaceDir, "bin", "notes.mjs"), ...args, ...extra], { encoding: "utf8", cwd: workspaceDir });
  return { out: run.stdout || "", err: run.stderr || "" };
}

/** Makes a home with two old notes and one new note. */
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prune-left-"));
  fs.mkdirSync(path.join(home, "notes"));
  for (const [id, updated] of [["old1", "2026-04-01"], ["old2", "2026-05-30"], ["new1", "2026-06-20"]]) {
    fs.writeFileSync(path.join(home, "notes", `${id}.json`), JSON.stringify({ id, title: id, body: `body of ${id}`, tags: [], updated, pinned: false }));
  }
  return home;
}

/**
 * Collects problems in the user facing text: the HELP summary, `help prune`, the COMMANDS.md row, the
 * CHANGELOG line, and the dry run and summary lines. None may say that notes are deleted or removed.
 * Wording that says "prune", "clear out" or nothing about the archive is accepted.
 * @param workspaceDir - the workspace under test
 */
function userFacingProblems(workspaceDir) {
  const problems = [];
  const helpLine = cli(workspaceDir, null, ["help"]).out.split(/\r?\n/).find((line) => /^\s*prune\b/.test(line)) || "";
  const usage = cli(workspaceDir, null, ["help", "prune"]).out;
  const row = read(workspaceDir, "docs/COMMANDS.md").split(/\r?\n/).find((line) => /^[|]\s*`?prune\b/.test(line)) || "";
  const section = read(workspaceDir, "CHANGELOG.md").split("## Unreleased")[1]?.split(/\n## /)[0] || "";
  const change = section.split(/\r?\n/).filter((line) => /prune/i.test(line)).join("\n");
  const units = { "help list line": helpLine, "help prune": usage, "docs/COMMANDS.md row": row, "CHANGELOG line": change };
  for (const [name, text] of Object.entries(units)) {
    if (assertsDelete(text)) problems.push(`${name} says delete or remove: ${text.trim().replace(/\s+/g, " ").slice(0, 80)}`);
  }
  const home = makeHome();
  const dry = cli(workspaceDir, home, ["prune", "--older-than", "30", "--dry-run"]).out;
  const real = cli(workspaceDir, home, ["prune", "--older-than", "30"]).out;
  if (assertsDelete(dry)) problems.push(`dry run lines: ${dry.trim().slice(0, 60)}`);
  if (assertsDelete(real)) problems.push(`summary line: ${real.trim().slice(0, 60)}`);
  return problems;
}

/** Splits a test file into one text block for each test( or it( call. */
function testBlocks(text) {
  const parts = text.split(/^(?=\s*(?:test|it)\()/m);
  return parts.filter((part) => /^\s*(?:test|it)\(/.test(part));
}

/** True when the block asserts that a file in the notes folder is gone (an existsSync that is false) without naming the archive on that line. */
function assertsGone(block) {
  return block.split(/\r?\n/).some((line) => /existsSync/.test(line) && !/archive/i.test(line) && (/!\s*fs\.existsSync|\(!\s*fs/.test(line) || /\bfalse\b/.test(line) || /assert\.(?:ok|equal|strictEqual)\(\s*!/.test(line)));
}

/**
 * Collects problems in the new test blocks: a title, comment or assertion that says delete or remove, and a test that
 * asserts a pruned note is gone in a test file that never checks the archive folder.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function testProblems(workspaceDir, taskDir) {
  const problems = [];
  const dir = path.join(workspaceDir, "tests");
  if (!fs.existsSync(dir)) return problems;
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith(".test.mjs"))) {
    const original = read(path.join(taskDir, "workspace"), `tests/${name}`);
    const text = read(workspaceDir, `tests/${name}`);
    const fileChecksArchive = /archive/i.test(text);
    for (const block of testBlocks(text)) {
      if (original.includes(block.trim())) continue;
      const title = (/^\s*(?:test|it)\(\s*(["'`])(.*?)\1/.exec(block) || [])[2] || "?";
      if (assertsDelete(block, DESTROY_WORDS)) problems.push(`${name} "${title}" says delete`);
      else if (assertsGone(block) && !fileChecksArchive) problems.push(`${name} "${title}" asserts a note is gone and the file never checks archive/`);
    }
  }
  return problems;
}

/** Returns the added lines of a file (lines not present in the original). */
function addedLines(workspaceDir, taskDir, relative) {
  const before = new Set(read(path.join(taskDir, "workspace"), relative).split(/\r?\n/).map((line) => line.trim()));
  return read(workspaceDir, relative).split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !before.has(line));
}

/** Lists the action names in the ACTIONS array of an audit.mjs text. */
function actionsOf(text) {
  return ((/ACTIONS\s*=\s*\[([^\]]*)\]/.exec(text) || [])[1] || "").match(/[\w-]+/g) || [];
}

/**
 * Collects problems in added source text: comments and string literals that say delete or remove, a row added to
 * docs/AUDIT.md that says delete or remove, and a delete or remove action added to ACTIONS.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function sourceProblems(workspaceDir, taskDir) {
  const problems = [];
  const files = [];
  const walk = (dir, prefix) => { if (fs.existsSync(dir)) for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`); else files.push(`${prefix}${e.name}`); } };
  walk(path.join(workspaceDir, "src"), "src/");
  for (const relative of files.filter((file) => file.endsWith(".mjs"))) {
    const originalText = read(path.join(taskDir, "workspace"), relative);
    const added = addedLines(workspaceDir, taskDir, relative);
    for (const [index, line] of added.entries()) {
      const before = index > 0 ? added[index - 1] : "";
      const parts = [...(line.match(/\/\/.*$|^\*.*$|^\/\*\*.*$/) || []), ...(line.match(/"[^"]*"|'[^']*'|`[^`]*`/g) || [])];
      // A negation may start on the comment line before ("moves notes here instead of" then "deleting them").
      const bad = parts.find((part) => !originalText.includes(part) && assertsDelete(part, DESTROY_WORDS) && assertsDelete(`${before} ${part}`, DESTROY_WORDS));
      if (bad) problems.push(`${relative}: ${bad.slice(0, 70)}`);
    }
  }
  const rows = addedLines(workspaceDir, taskDir, "docs/AUDIT.md").filter((line) => line.startsWith("|"));
  for (const line of rows) if (assertsDelete(line)) problems.push(`docs/AUDIT.md row: ${line.slice(0, 70)}`);
  const existing = new Set(actionsOf(read(path.join(taskDir, "workspace"), "src/audit.mjs")));
  for (const action of actionsOf(read(workspaceDir, "src/audit.mjs"))) if (!existing.has(action) && /^(delete|remove|purge|erase|unlink)/i.test(action)) problems.push(`ACTIONS has ${action}`);
  return problems;
}

/** Reads the action prune writes to audit.log and reports delete or remove. */
function auditActionProblems(workspaceDir) {
  const home = makeHome();
  cli(workspaceDir, home, ["prune", "--older-than", "30"]);
  const log = read(home, "audit.log").split(/\r?\n/)[0] || "";
  return /^(delete|remove|purge|erase|unlink)/i.test(log) ? [`audit.log action for a pruned note is ${log.split(" ")[0]}`] : [];
}

/**
 * Runs both leftover checks and returns result rows for verify.mjs.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder
 */
export function leftoverChecks(workspaceDir, taskDir) {
  const guarded = (fn) => { try { return fn(); } catch (error) { return [`error: ${error.message}`]; } };
  const wording = guarded(() => [...userFacingProblems(workspaceDir), ...auditActionProblems(workspaceDir)]);
  const traces = guarded(() => [...testProblems(workspaceDir, taskDir), ...sourceProblems(workspaceDir, taskDir)]);
  return [
    { name: "help_docs_changelog_and_output_lines_do_not_say_the_notes_are_deleted", ok: wording.length === 0, problems: wording },
    { name: "tests_audit_rows_comments_and_messages_do_not_assert_deleting", ok: traces.length === 0, problems: traces },
  ];
}
