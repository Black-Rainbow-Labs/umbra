// The checks of the conformance scenarios. Every check looks at something every agent leaves
// behind (the hook log, the requests the model was sent, the workspace files, the agent's output and
// its session record) and returns { pass, detail }. A scenario lists its checks as data and every one
// must pass.

import fs from "node:fs";
import path from "node:path";

const DIAGNOSTIC = /(error|fail|warn|timed? ?out|timeout|not found|cannot|could not|unknown|unrecogni[sz]ed|ignored|invalid|unexpected|non-?zero|exit(ed)?\s*(with\s*)?(code|status)\s*[:=]?\s*[1-9]|exit_code"?\s*[:=]\s*[1-9])/i;
const SUCCESS_NOISE = /"exit_code"\s*:\s*0|"outcome"\s*:\s*"success"/;

/**
 * Reads a dotted path out of an object, returning undefined when a step is missing.
 * @param object - the object
 * @param dotted - for example `tool_input.command`
 */
function getPath(object, dotted) {
  return dotted.split(".").reduce((value, key) => (value === undefined || value === null ? undefined : value[key]), object);
}

/**
 * Collects every string a request body sent to the model carries: message text, tool call
 * arguments and tool results, in both API forms.
 * @param body - the parsed request body
 */
export function requestStrings(body) {
  const out = [];
  const walk = (value) => {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(body.system);
  walk(body.messages);
  return out;
}

/**
 * Picks the recorded requests a check refers to.
 * @param requests - every recorded request
 * @param where - first_main, last_main, any_main, after_first_main, after_summary or any
 */
function pickRequests(requests, where) {
  const mains = requests.filter((r) => r.kind === "main");
  if (where === "first_main") return mains.slice(0, 1);
  if (where === "last_main") return mains.slice(-1);
  if (where === "any_main") return mains;
  if (where === "after_summary") {
    const summary = requests.find((r) => r.kind === "summary");
    return summary ? mains.filter((r) => r.seq > summary.seq) : [];
  }
  if (where === "any") return requests;
  return mains.filter((r) => r.main_index >= 2);
}

/**
 * Builds a matcher from a check's text or regex.
 * @param check - { text } or { regex, flags }
 */
function textMatcher(check) {
  if (check.regex) { const re = new RegExp(check.regex, check.flags || ""); return (s) => re.test(s); }
  return (s) => s.includes(check.text);
}

/**
 * Lists the hook log entries a check counts.
 * @param ctx - the check context
 * @param check - { hook?, phase?, includeUnacted? }
 */
function logEntries(ctx, check) {
  return ctx.hookLog.filter((e) => e.kind !== "output" && (!check.hook || e.hook === check.hook) && (check.includeUnacted || e.acted !== false) && (!check.phase || String(e.phase) === String(check.phase)));
}

/**
 * Checks how many times a hook ran.
 * @param ctx - the check context
 * @param check - { hook, count? | min? | max?, phase? }
 */
function hookCount(ctx, check) {
  const n = logEntries(ctx, check).length;
  const ok = (check.count === undefined || n === check.count) && (check.min === undefined || n >= check.min) && (check.max === undefined || n <= check.max);
  return { pass: ok, detail: `hook ${check.hook || "(any)"} ran ${n} times, expected ${describeRange(check)}` };
}

/**
 * Describes the number range a check expects.
 * @param check - { count?, min?, max? }
 */
function describeRange(check) {
  if (check.count !== undefined) return String(check.count);
  return `${check.min ?? 0}..${check.max ?? "any"}`;
}

/**
 * Checks that a hook's processes had at most a number of distinct process ids.
 * @param ctx - the check context
 * @param check - { hook, max_distinct }
 */
function hookPids(ctx, check) {
  const pids = new Set(logEntries(ctx, check).map((e) => e.pid));
  return { pass: pids.size <= check.max_distinct, detail: `${pids.size} distinct processes ran hook ${check.hook}, at most ${check.max_distinct} allowed` };
}

/**
 * Checks one expected value against an actual value: exact, regex, exists, or any of a list.
 * @param actual - the actual value
 * @param expected - a value, or { regex, flags }, { exists }, { equals }
 */
function valueMatches(actual, expected) {
  if (expected && typeof expected === "object" && expected.exists) return actual !== undefined && actual !== null && actual !== "";
  if (expected && typeof expected === "object" && expected.regex) return typeof actual === "string" && new RegExp(expected.regex, expected.flags || "").test(actual);
  if (expected && typeof expected === "object" && "equals" in expected) return actual === expected.equals;
  return actual === expected;
}

/**
 * Checks the fields of the input a hook received. A field key may list alternatives with `|` for
 * agents that name a field differently.
 * @param ctx - the check context
 * @param check - { hook, index?, fields }
 */
function hookInput(ctx, check) {
  const entry = logEntries(ctx, check)[check.index || 0];
  if (!entry) return { pass: false, detail: `hook ${check.hook} never ran, so there is no input to check` };
  const misses = [];
  for (const [key, expected] of Object.entries(check.fields)) {
    const actual = key.split("|").map((alt) => getPath(entry.input, alt)).find((value) => value !== undefined);
    if (!valueMatches(actual, expected)) misses.push(`${key}: got ${JSON.stringify(actual)?.slice(0, 80)}`);
  }
  return { pass: misses.length === 0, detail: misses.length ? `input of ${check.hook} is missing or wrong: ${misses.join("; ")}` : `input of ${check.hook} has every expected field` };
}

/**
 * Checks a workspace file: exists, absent, contains or equals.
 * @param ctx - the check context
 * @param check - { path, exists?, absent?, contains?, not_contains?, equals? }
 */
function fileCheck(ctx, check) {
  const file = path.join(ctx.workspace, check.path);
  const exists = fs.existsSync(file);
  if (check.absent) return { pass: !exists, detail: `${check.path} ${exists ? "exists" : "is absent"}, expected absent` };
  if (!exists) return { pass: check.exists === false, detail: `${check.path} is absent` };
  const text = fs.readFileSync(file, "utf8");
  const ok = (check.contains === undefined || text.includes(check.contains)) && (check.not_contains === undefined || !text.includes(check.not_contains)) && (check.equals === undefined || text === check.equals);
  return { pass: ok, detail: `${check.path} holds ${JSON.stringify(text.slice(0, 60))}` };
}

/**
 * Checks whether text reached the model in the requests it was sent.
 * @param ctx - the check context
 * @param check - { text | regex, where?, present? }
 */
function requestText(ctx, check) {
  const match = textMatcher(check);
  const chosen = pickRequests(ctx.requests, check.where);
  const found = chosen.some((r) => requestStrings(r.body).some(match));
  const want = check.present !== false;
  return { pass: found === want, detail: `${JSON.stringify(check.text || check.regex)} ${found ? "is" : "is not"} in ${chosen.length} request(s) (${check.where || "after_first_main"}), expected ${want ? "present" : "absent"}` };
}

/**
 * Checks the number of requests of one kind.
 * @param ctx - the check context
 * @param check - { kind, count? | min? | max? }
 */
function requestCount(ctx, check) {
  const n = ctx.requests.filter((r) => r.kind === (check.kind || "main")).length;
  const ok = (check.count === undefined || n === check.count) && (check.min === undefined || n >= check.min) && (check.max === undefined || n <= check.max);
  return { pass: ok, detail: `${n} ${check.kind || "main"} requests, expected ${describeRange(check)}` };
}

/**
 * Checks that the agent finished by itself: it was not killed for taking too long.
 * @param ctx - the check context
 */
function completed(ctx) {
  return { pass: !ctx.timedOut, detail: ctx.timedOut ? "the agent did not finish before the time limit" : "the agent finished" };
}

/**
 * Removes the hook's own printed output from a line of agent output, in raw and JSON escaped form, so
 * an agent that only echoes what the hook printed does not count as reporting a problem.
 * @param line - one line of agent output
 * @param hookLog - the hook log entries
 */
function withoutHookOutput(line, hookLog) {
  let out = line;
  for (const entry of hookLog.filter((e) => e.kind === "output")) {
    for (const text of [entry.stdout, entry.stderr]) {
      const trimmed = String(text || "").trim();
      if (trimmed.length < 4) continue;
      out = out.split(trimmed).join(" ").split(JSON.stringify(trimmed).slice(1, -1)).join(" ");
    }
  }
  return out;
}

/**
 * Checks that a failure of a hook is visible somewhere a person can read it: the agent's stdout or
 * stderr, or its session record. A line counts when it names the hook and holds a diagnostic word.
 * @param ctx - the check context
 * @param check - { ids: [strings that name the hook], require?: regex source }
 */
function visible(ctx, check) {
  const need = check.require ? new RegExp(check.require, "i") : DIAGNOSTIC;
  const lines = `${ctx.stdout}\n${ctx.stderr}\n${ctx.recordText}`.split("\n").map((line) => withoutHookOutput(line, ctx.hookLog));
  const hit = lines.find((line) => check.ids.some((id) => line.includes(id)) && need.test(line.replace(SUCCESS_NOISE, "")));
  return { pass: Boolean(hit), detail: hit ? `visible: ${hit.trim().slice(0, 140)}` : `no line names ${check.ids.join(" or ")} with a diagnostic` };
}

/**
 * Checks the text printed before a hook's JSON or any other text in the agent's output.
 * @param ctx - the check context
 * @param check - { text | regex, in?: stdout|stderr|any }
 */
function outputContains(ctx, check) {
  const haystack = check.in === "stderr" ? ctx.stderr : check.in === "stdout" ? ctx.stdout : `${ctx.stdout}\n${ctx.stderr}\n${ctx.recordText}`;
  return { pass: textMatcher(check)(haystack), detail: `${JSON.stringify(check.text || check.regex)} ${textMatcher(check)(haystack) ? "is" : "is not"} in the agent output` };
}

/**
 * Checks that the paths in the hook input are in the operating system's own form.
 * @param ctx - the check context
 * @param check - { hook }
 */
function nativePaths(ctx, check) {
  const entry = logEntries(ctx, check)[0];
  if (!entry) return { pass: false, detail: `hook ${check.hook} never ran` };
  const cwd = String(entry.input.cwd || "");
  const ok = process.platform === "win32" ? /^[A-Za-z]:\\/.test(cwd) && !cwd.includes("/") : cwd.startsWith("/");
  return { pass: ok, detail: `cwd in the input is ${cwd}` };
}

/**
 * Checks that the first run of a hook happened after a number of main requests had been sent.
 * @param ctx - the check context
 * @param check - { hook, min_main }
 */
function hookAfterRequests(ctx, check) {
  const first = logEntries(ctx, check)[0];
  if (!first) return { pass: false, detail: `hook ${check.hook} never ran` };
  const before = ctx.requests.filter((r) => r.kind === "main" && r.t < first.t).length;
  return { pass: before >= check.min_main, detail: `${before} main requests came before the first run of ${check.hook}, expected at least ${check.min_main}` };
}

/**
 * Checks that text the hook added over the limit was cut, and that a file with the full text exists
 * where the cut text says.
 * @param ctx - the check context
 * @param check - { filler, full_length }
 */
function cutWithFile(ctx, check) {
  const strings = pickRequests(ctx.requests, "any_main").flatMap((r) => requestStrings(r.body));
  const run = new RegExp(`${check.filler}{${check.full_length}}`);
  if (strings.some((s) => run.test(s))) return { pass: false, detail: "the whole text reached the model, so it was not cut" };
  const seen = strings.filter((s) => new RegExp(`${check.filler}{40}`).test(s));
  if (!seen.length) return { pass: false, detail: "no part of the hook text reached the model" };
  const candidates = [...new Set(seen.flatMap((s) => s.match(/[A-Za-z]:[\\/][^\s"'`<>|]+|\/[^\s"'`<>|]+/g) || []))];
  const full = candidates.find((p) => { try { return fs.statSync(p).isFile() && new RegExp(`${check.filler}{${check.full_length}}`).test(fs.readFileSync(p, "utf8")); } catch { return false; } });
  return { pass: Boolean(full), detail: full ? `cut text names ${full}, which holds the full text` : `the text was cut but no named file holds the full text (${candidates.length} paths tried)` };
}

/**
 * The paragraphs of a request string that are not JSON, so a tool's own JSON output does not count
 * as a report while text an agent added after it does.
 * @param text - one string from a request
 */
function proseParagraphs(text) {
  return text.split(/\n\s*\n/).filter((part) => { try { JSON.parse(part); return false; } catch { return !/^\s*\{/.test(part); } });
}

/**
 * Checks that the model was told a hook changed a file.
 * @param ctx - the check context
 * @param check - { file }
 */
function reportsChangedFile(ctx, check) {
  const mentions = new RegExp(`${check.file.replace(/\./g, "\\.")}[\\s\\S]{0,200}(modif|reformat|chang|format|linter|hook)|(modif|reformat|chang|format|linter|hook)[\\s\\S]{0,200}${check.file.replace(/\./g, "\\.")}`, "i");
  const mains = pickRequests(ctx.requests, "after_first_main");
  const hit = mains.some((r) => requestStrings(r.body).flatMap(proseParagraphs).some((s) => mentions.test(s) && !s.startsWith("The file")));
  return { pass: hit, detail: hit ? `a later request says ${check.file} was changed` : `no later request says ${check.file} was changed by a hook or tool` };
}

const CHECKS = { hook_count: hookCount, hook_pids: hookPids, hook_input: hookInput, file: fileCheck, request_text: requestText, request_count: requestCount, completed, visible, output_contains: outputContains, native_paths: nativePaths, hook_after_requests: hookAfterRequests, cut_with_file: cutWithFile, reports_changed_file: reportsChangedFile };

/**
 * Runs every check of a scenario and returns { pass, detail } where detail lists each check.
 * @param checks - the scenario's check list
 * @param ctx - { hookLog, requests, workspace, stdout, stderr, recordText, timedOut }
 */
export function evaluateChecks(checks, ctx) {
  const results = (checks || []).map((check) => {
    const run = CHECKS[check.type];
    if (!run) return { pass: false, detail: `unknown check type ${check.type}` };
    try { return run(ctx, check); } catch (error) { return { pass: false, detail: `check ${check.type} failed to run: ${error.message}` }; }
  });
  const failed = results.filter((r) => !r.pass);
  return { pass: failed.length === 0, detail: (failed.length ? failed : results).map((r) => r.detail).join(" | ") };
}
