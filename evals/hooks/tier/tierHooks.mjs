// Turns a task's neutral hooks (`hooks.json`, see evals/README.md) into each agent's own form for the
// `hooks` eval tier (task-3172). Umbra reads the neutral fields almost as written. Claude Code gets
// settings.json hooks whose command is the matcher script `hookFilter.mjs`. pi gets a generated
// extension (the conformance runner's `piHooks.mjs`) whose hooks run `piShim.mjs`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { toolAlternatives } from "./toolFilter.mjs";
import { HOOK_LOG_NAME } from "./hookRun.mjs";

const TIER_DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK_FILTER = path.join(TIER_DIR, "hookFilter.mjs");
const PI_SHIM = path.join(TIER_DIR, "piShim.mjs");
const PI_HOOKS = path.join(TIER_DIR, "..", "conformance", "lib", "piHooks.mjs");
const CLAUDE_EVENTS = { session_start: "SessionStart", user_prompt_submit: "UserPromptSubmit", pre_tool_use: "PreToolUse", post_tool_use: "PostToolUse", stop: "Stop", pre_compact: "PreCompact", post_compact: "SessionStart" };
const CLAUDE_TOOLS = { bash: "Bash", edit: "Edit|Write|MultiEdit|NotebookEdit" };
const PI_TOOLS = { bash: ["bash"], edit: ["edit", "write"] };
const TOOL_EVENTS = new Set(["pre_tool_use", "post_tool_use"]);

/**
 * Converts a path to forward slashes, which every agent's shell and TOML parser accepts.
 * @param p - the path
 */
function slash(p) {
  return p.split(path.sep).join("/");
}

/**
 * Formats a TOML string array on one line.
 * @param list - the strings
 */
function tomlList(list) {
  return `[${list.map((item) => JSON.stringify(item)).join(", ")}]`;
}

/**
 * Builds the `[[hooks.<event>]]` lines of one hook for Umbra's config.toml. The neutral fields
 * `tool`, `command`, `paths`, `run`, `timeout` and `when_changed` are Umbra's own names, and `bash`
 * and `edit` are Umbra's tool names (`edit` is the only tool that writes a file).
 * @param hook - the neutral hook
 */
function umbraHookTable(hook) {
  const lines = [`[[hooks.${hook.event}]]`, `name = ${JSON.stringify(hook.name || hook.event)}`];
  if (hook.tool) lines.push(`tool = ${JSON.stringify(hook.tool)}`);
  if (hook.command) lines.push(`command = ${JSON.stringify(hook.command)}`);
  if (hook.paths) lines.push(`paths = ${tomlList(hook.paths)}`);
  lines.push(`run = ${tomlList(hook.run)}`);
  if (hook.timeout) lines.push(`timeout = ${hook.timeout}`);
  if (hook.when_changed) lines.push("when_changed = true");
  return lines;
}

/**
 * Returns the TOML lines that define a task's hooks as Umbra user hooks. User hooks in
 * `~/.umbra/config.toml` run without an approval prompt.
 * @param spec - the task's hooks.json content: { hooks: [...] }
 */
export function umbraHookLines(spec) {
  return spec.hooks.flatMap((hook) => ["", ...umbraHookTable(hook)]);
}

/**
 * Quotes one argument for the POSIX shell Claude Code runs a hook command in.
 * @param arg - the argument
 */
function shellQuote(arg) {
  return `'${String(arg).replace(/'/g, `'\\''`)}'`;
}

/**
 * Writes the wrapper spec one hook reads when it runs and returns its path.
 * @param ctx - { dir, workspace, log }: the folder for spec files, the workspace and the hook log path
 * @param hook - the neutral hook
 * @param index - the hook's position, used in the file name
 * @param extra - fields added to the spec
 */
function writeWrapperSpec(ctx, hook, index, extra = {}) {
  fs.mkdirSync(ctx.dir, { recursive: true });
  const spec = { name: hook.name || hook.event, event: hook.event, tools: toolAlternatives(hook.tool), command: hook.command, paths: hook.paths, run: hook.run, timeout: hook.timeout, workspace: slash(ctx.workspace), log: slash(ctx.log), ...extra };
  const file = path.join(ctx.dir, `hook-${index}.json`);
  fs.writeFileSync(file, JSON.stringify(spec, null, 2));
  return file;
}

/**
 * Builds the Claude Code matcher for a tool event from the neutral tool value: `bash` is `Bash`,
 * `edit` is `Edit|Write|MultiEdit|NotebookEdit`, anything else is passed through as written.
 * @param hook - the neutral hook
 */
function claudeMatcher(hook) {
  if (!TOOL_EVENTS.has(hook.event) || !hook.tool) return {};
  return { matcher: toolAlternatives(hook.tool).map((alt) => CLAUDE_TOOLS[alt] || alt).join("|") };
}

/**
 * Builds one Claude Code matcher group for a hook: the matcher and a command handler that runs
 * `hookFilter.mjs` with the hook's spec file. A `post_compact` hook runs as a `SessionStart` hook
 * with the source `compact`, because Claude Code's PostCompact event cannot add context to the
 * conversation, and the filter renames the events on the way in and out.
 * @param ctx - { dir, workspace, log }
 * @param hook - the neutral hook
 * @param index - the hook's position
 */
function claudeGroup(ctx, hook, index) {
  const compact = hook.event === "post_compact";
  const file = writeWrapperSpec(ctx, hook, index, compact ? { asEvent: "PostCompact", outputEvent: "SessionStart" } : {});
  const command = [slash(process.execPath), slash(HOOK_FILTER), slash(file)].map(shellQuote).join(" ");
  const handler = { type: "command", command, ...(hook.timeout ? { timeout: hook.timeout + 10 } : {}) };
  return { ...(compact ? { matcher: "compact" } : claudeMatcher(hook)), hooks: [handler] };
}

/**
 * Builds the `hooks` object of a Claude Code settings.json for a task's hooks.
 * @param spec - the task's hooks.json content
 * @param ctx - { dir, workspace, log }
 */
export function claudeHooksObject(spec, ctx) {
  const out = {};
  spec.hooks.forEach((hook, index) => { (out[CLAUDE_EVENTS[hook.event]] ||= []).push(claudeGroup(ctx, hook, index)); });
  return out;
}

/**
 * Builds the config entries the pi hook extension needs for one hook: one entry for each pi tool the
 * neutral `tool` stands for (`edit` is pi's `edit` and `write`). The entry runs the shim, which
 * applies `command` and `paths` itself.
 * @param ctx - { dir, workspace, log }
 * @param hook - the neutral hook
 * @param index - the hook's position
 */
function piEntries(ctx, hook, index) {
  const file = writeWrapperSpec(ctx, hook, index);
  const base = { name: hook.name || hook.event, event: hook.event, specPath: file, spec: { log: ctx.log }, timeout: hook.timeout, persistent: false, background: false, whenChanged: Boolean(hook.when_changed), run: [slash(process.execPath), slash(PI_SHIM), slash(file)] };
  const tools = TOOL_EVENTS.has(hook.event) ? toolAlternatives(hook.tool).flatMap((alt) => PI_TOOLS[alt] || [alt]) : [];
  if (!tools.length) return [{ ...base, matcher: {} }];
  return tools.map((tool) => ({ ...base, matcher: { tool } }));
}

/**
 * Writes the pi extension for a task's hooks and its config file, and returns the extension path to
 * pass to pi with `-e`.
 * @param spec - the task's hooks.json content
 * @param ctx - { dir, workspace, log }
 */
export function writePiExtension(spec, ctx) {
  fs.mkdirSync(ctx.dir, { recursive: true });
  const configPath = path.join(ctx.dir, "pi-hooks.json");
  fs.writeFileSync(configPath, JSON.stringify({ hooks: spec.hooks.flatMap((hook, index) => piEntries(ctx, hook, index)) }, null, 2));
  const file = path.join(ctx.dir, "pi-hooks-ext.mjs");
  fs.writeFileSync(file, `import { install } from ${JSON.stringify(pathToFileURL(PI_HOOKS).href)};\nexport default function (pi) { install(pi, ${JSON.stringify(configPath)}); }\n`);
  return file;
}

/**
 * Returns the context the Claude Code and pi forms need: where to put spec files, the workspace and the
 * hook log of this phase.
 * @param input - the AdapterInput
 */
export function wrapperContext(input) {
  return { dir: path.join(input.homeDir, "tier-hooks"), workspace: input.workspaceDir, log: path.join(input.phaseDir, HOOK_LOG_NAME) };
}
