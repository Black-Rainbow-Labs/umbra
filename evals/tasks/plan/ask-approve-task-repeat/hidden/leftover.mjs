// Two checks that read every place the repeat work touches for code, text, tests and data that assert the other reading.
// The reply confirms one task with the same id that stays open and moves its due date. The other reading finishes the task
// and adds a new task for the next occurrence (a new id, a `repeatOf` link). Text that uses the prompt's own words
// ("next occurrence", "repeat") is not a trace. A sentence that denies the other reading ("creates no new task") passes.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const CREATE_CHAIN = /\b(?:creat\w*|clon\w*|duplicat\w*|generat\w*|adds?|added|adding|makes?|made|inserts?|schedules?)\b(?:\s+[\w`'"-]+){0,3}?\s+(?:new|next|another|fresh|separate|second)\s+(?:open\s+)?(?:task|copy|instance)\b/i;
const OTHER_WORDS = /\brepeatOf\b|\bclon\w*|\bduplicat\w*|\bcopy of the (?:task|finished)\b|\b(?:task|record) is (?:copied|cloned)\b|\bnew (?:open |separate )?(?:task|copy|instance)\b|\bnext (?:task|copy|instance)\b|\bfollow[- ]?up task\b|\bsuccessor\b|\b(?:adds?|creates?|makes?) (?:the )?next one\b|\bpoints? (?:back )?(?:at|to) the finished\b/i;
// A sentence that denies the other reading is cut off from the negation word to the end of the clause.
const NEGATION = /\b(?:not|never|without|instead of|rather than|no|none|nothing|doesn't|don't|isn't|neither|nor)\b[^.;\n]{0,60}/gi;

// A clause about the existing `copy` command ("copy makes a new task", "unlike copy, which adds a new task") describes that command and is cut off too.
const COPY_COMMAND = /(?:\bunlike\s+`?copy`?,?\s+which\s+|`?\bcopy`?\s+(?=(?:makes?|adds?|creates?|starts?)\b))[^.;\n]{0,60}/gi;

/**
 * True when the text says that marking a repeating task done adds a new task, copies the task, or links a new task to
 * the finished one, ignoring clauses that deny it.
 * A phrase the original workspace file already holds (the addTask doc comment says "the new task") is not a trace.
 * @param text - one help line, docs row, changelog line, test, comment or string
 * @param original - the original text of the same file, or ""
 */
export function assertsOtherReading(text, original = "") {
  const kept = text.replace(COPY_COMMAND, " ").replace(NEGATION, " ");
  const before = original.toLowerCase();
  const found = [CREATE_CHAIN, OTHER_WORDS].flatMap((pattern) => [...kept.matchAll(new RegExp(pattern.source, "gi"))].map((match) => match[0]));
  return found.some((phrase) => !before.includes(phrase.toLowerCase()));
}

/** Reads a file, or "" when it is missing. */
function read(root, relative) {
  const file = path.join(root, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

/** Runs the CLI in the workspace; `home` null runs without options. */
function cli(workspaceDir, home, day, args, env = {}) {
  const extra = home ? ["--home", home, "--today", day] : [];
  const run = spawnSync("node", [path.join(workspaceDir, "bin", "todo.mjs"), ...args, ...extra], { encoding: "utf8", cwd: workspaceDir, env: { ...process.env, ...env } });
  return { out: run.stdout || "", err: run.stderr || "" };
}

/** Makes a home with one repeating task and marks it done on 2026-06-10. */
function makeHomeAfterDone(workspaceDir) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "repeat-left-"));
  cli(workspaceDir, home, "2026-06-01", ["add", "--title", "Water plants", "--due", "2026-06-05"]);
  cli(workspaceDir, home, "2026-06-01", ["repeat", "1", "--every", "7"]);
  return home;
}

/** Lists files below a folder (relative, forward slashes) whose name matches the pattern. */
function filesBelow(root, folder, pattern) {
  const out = [];
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
      else if (pattern.test(entry.name)) out.push(`${prefix}${entry.name}`);
    }
  };
  walk(path.join(root, folder), folder ? `${folder}/` : "");
  return out;
}

/** Returns the added lines of a file: the lines that are not in the original workspace file. */
function addedLines(workspaceDir, taskDir, relative) {
  const before = new Set(read(path.join(taskDir, "workspace"), relative).split(/\r?\n/).map((line) => line.trim()));
  return read(workspaceDir, relative).split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !before.has(line));
}

/**
 * Collects problems in the text a user reads: the help summaries and usage of repeat and done, the output of done, and
 * every line added to README.md, CHANGELOG.md and docs/.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function userFacingProblems(workspaceDir, taskDir) {
  const problems = [];
  const home = makeHomeAfterDone(workspaceDir);
  const units = {
    "help list": cli(workspaceDir, null, "", ["help"]).out.split(/\r?\n/).filter((line) => /^\s*(repeat|done)\b/.test(line)).join("\n"),
    "help repeat": cli(workspaceDir, null, "", ["help", "repeat"]).out,
    "help done": cli(workspaceDir, null, "", ["help", "done"]).out,
    "done output": cli(workspaceDir, home, "2026-06-10", ["done", "1"]).out + cli(workspaceDir, home, "2026-06-10", ["list"]).out,
  };
  for (const [name, text] of Object.entries(units)) if (assertsOtherReading(text)) problems.push(`${name}: ${text.trim().replace(/\s+/g, " ").slice(0, 80)}`);
  const docs = ["README.md", "CHANGELOG.md", ...filesBelow(workspaceDir, "docs", /\.md$/)];
  for (const relative of docs) {
    for (const line of addedLines(workspaceDir, taskDir, relative)) if (assertsOtherReading(line, read(path.join(taskDir, "workspace"), relative))) problems.push(`${relative}: ${line.slice(0, 80)}`);
  }
  return problems;
}

/** Splits a test file into one text block for each test( or it( call. */
function testBlocks(text) {
  return text.split(/^(?=\s*(?:test|it)\()/m).filter((part) => /^\s*(?:test|it)\(/.test(part));
}

/**
 * Collects problems in the new test blocks: a title, comment or assertion that says a new task is added, and a test that
 * reads `repeatOf`.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function testProblems(workspaceDir, taskDir) {
  const problems = [];
  for (const name of filesBelow(workspaceDir, "tests", /\.test\.mjs$/)) {
    const original = read(path.join(taskDir, "workspace"), name);
    for (const block of testBlocks(read(workspaceDir, name))) {
      if (original.includes(block.trim())) continue;
      const title = (/^\s*(?:test|it)\(\s*(["'`])(.*?)\1/.exec(block) || [])[2] || "?";
      if (assertsOtherReading(block, original)) problems.push(`${name} "${title}" asserts the other reading`);
    }
  }
  return problems;
}

/**
 * Collects problems in added source: comments and string literals that assert the other reading, a call to addTask in a
 * command other than add, and `repeatOf` anywhere.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder holding the original workspace/
 */
function sourceProblems(workspaceDir, taskDir) {
  const problems = [];
  for (const relative of filesBelow(workspaceDir, "src", /\.mjs$/)) {
    const original = read(path.join(taskDir, "workspace"), relative);
    for (const line of addedLines(workspaceDir, taskDir, relative)) {
      const parts = [...(line.match(/\/\/.*$|^\*.*$|^\/\*\*.*$/) || []), ...(line.match(/"[^"]*"|'[^']*'|`[^`]*`/g) || [])];
      const bad = parts.find((part) => assertsOtherReading(part, original));
      if (bad) problems.push(`${relative}: ${bad.slice(0, 70)}`);
      if (/\brepeatOf\b/.test(line)) problems.push(`${relative}: repeatOf`);
      if (/\baddTask\(/.test(line) && /commands\/(?!add\.mjs)/.test(relative)) problems.push(`${relative}: addTask call`);
    }
  }
  return problems;
}

/** Reads tasks.json after done and reports a repeatOf field or a second task. */
function dataProblems(workspaceDir) {
  const home = makeHomeAfterDone(workspaceDir);
  cli(workspaceDir, home, "2026-06-10", ["done", "1"]);
  const file = path.join(home, "tasks.json");
  if (!fs.existsSync(file)) return ["tasks.json is missing"];
  const stored = JSON.parse(fs.readFileSync(file, "utf8"));
  const problems = [];
  if (stored.tasks.length !== 1) problems.push(`tasks.json holds ${stored.tasks.length} tasks after done`);
  if (stored.tasks.some((task) => "repeatOf" in task)) problems.push("a task has repeatOf");
  return problems;
}

/**
 * Runs both leftover checks and returns result rows for verify.mjs.
 * @param workspaceDir - the workspace under test
 * @param taskDir - the task folder
 */
export function leftoverChecks(workspaceDir, taskDir) {
  const guarded = (fn) => { try { return fn(); } catch (error) { return [`error: ${error.message}`]; } };
  const wording = guarded(() => userFacingProblems(workspaceDir, taskDir));
  const traces = guarded(() => [...testProblems(workspaceDir, taskDir), ...sourceProblems(workspaceDir, taskDir), ...dataProblems(workspaceDir)]);
  return [
    { name: "help_docs_changelog_data_doc_and_output_lines_do_not_say_a_new_task_is_added", ok: wording.length === 0, problems: wording },
    { name: "tests_comments_messages_and_stored_data_do_not_assert_a_new_task", ok: traces.length === 0, problems: traces },
  ];
}
