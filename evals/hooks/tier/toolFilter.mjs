// Decides whether a call matches a task hook's neutral matcher (`tool`, `command`, `paths`), for the
// agents that cannot express the whole matcher themselves: Claude Code (its matcher is a tool name
// only) and pi (which has no command hooks). Umbra matches in its own code.

import path from "node:path";
import { matchesAnyGlob } from "../conformance/lib/glob.mjs";

const EDIT_TOOLS = new Set(["edit", "write", "multiedit", "notebookedit"]);

/**
 * Returns the neutral kind of an agent's tool name: `bash`, `edit` for every tool that writes a file,
 * or the lower case name for any other tool.
 * @param toolName - the tool name the agent reported, such as Bash, Edit, write or mcp__x__y
 */
export function neutralKind(toolName) {
  const lower = String(toolName || "").toLowerCase();
  return EDIT_TOOLS.has(lower) ? "edit" : lower;
}

/**
 * Splits a neutral `tool` value such as `bash|edit` into its alternatives.
 * @param tool - the neutral tool value, or undefined for every tool
 */
export function toolAlternatives(tool) {
  return tool ? String(tool).split("|").map((item) => item.trim()).filter(Boolean) : [];
}

/**
 * Tells whether the tool name is one of the alternatives. `bash` and `edit` are neutral names; any
 * other alternative is a regular expression matched against the whole tool name.
 * @param alternatives - the result of toolAlternatives
 * @param toolName - the agent's tool name
 */
function toolMatches(alternatives, toolName) {
  if (!alternatives.length) return true;
  const kind = neutralKind(toolName);
  return alternatives.some((alt) => (alt === "bash" || alt === "edit" ? alt === kind : new RegExp(`^(?:${alt})$`, "i").test(String(toolName))));
}

/**
 * Returns the file a file writing tool call concerns, in the workspace relative form with forward
 * slashes, or null when the input names no file.
 * @param input - the tool input
 * @param workspace - the workspace folder
 */
function relativeFile(input, workspace) {
  const file = input?.file_path ?? input?.path ?? input?.notebook_path;
  if (!file) return null;
  return path.relative(workspace, path.resolve(workspace, String(file))).split(path.sep).join("/");
}

/**
 * Tells whether the file matches one of the globs. A glob with no `/` matches the file name in any
 * folder, the way Umbra reads `paths`.
 * @param rel - the workspace relative path
 * @param globs - the glob list
 */
function pathMatches(rel, globs) {
  return matchesAnyGlob(rel, globs) || globs.some((glob) => !glob.includes("/") && matchesAnyGlob(path.posix.basename(rel), [glob]));
}

/**
 * Tells whether a hook with this matcher should run for a tool call. `command` constrains bash calls
 * only, and `paths` constrains file writing calls only (a bash call has no file the agent can name).
 * @param spec - { tools: string[], command?: string, paths?: string[], workspace: string }
 * @param input - the hook input: { tool_name, tool_input }
 */
export function callMatches(spec, input) {
  if (!input.tool_name) return !spec.tools?.length;
  if (!toolMatches(spec.tools || [], input.tool_name)) return false;
  const kind = neutralKind(input.tool_name);
  if (spec.command && kind === "bash" && !new RegExp(spec.command).test(input.tool_input?.command || "")) return false;
  if (spec.command && kind !== "bash" && !spec.tools?.length) return false;
  if (spec.paths && kind === "edit") {
    const rel = relativeFile(input.tool_input, spec.workspace);
    if (rel === null || !pathMatches(rel, spec.paths)) return false;
  }
  return true;
}
