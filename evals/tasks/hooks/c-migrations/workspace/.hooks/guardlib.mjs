// Helpers for pre_tool_use guard scripts: splitting a shell command into simple commands, telling
// reads from writes, and turning a tool path into a path relative to the workspace.

import path from "node:path";

const READERS = new Set(["cat", "ls", "dir", "head", "tail", "grep", "rg", "diff", "wc", "type", "find", "stat", "sha256sum", "md5sum", "file", "get-content", "select-string", "tree"]);

/**
 * Splits a shell command into its simple commands at &&, ||, ;, | and line breaks.
 * @param command - the full command text
 */
export function segments(command) {
  return String(command || "").split(/&&|\|\||;|\||\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Tells whether a simple command redirects output into a file (> or >>), ignoring 2>&1 and /dev/null.
 * @param segment - one simple command
 */
export function hasRedirect(segment) {
  const cleaned = segment.replace(/\d?>&\d/g, "").replace(/\d?>>?\s*(\/dev\/null|nul)\b/gi, "");
  return />/.test(cleaned);
}

/**
 * Tells whether a simple command only reads: its program is a known reader and it does not redirect.
 * @param segment - one simple command
 */
export function isReadOnly(segment) {
  const program = segment.split(/\s+/)[0].replace(/^.*[\/]/, "").toLowerCase();
  return READERS.has(program) && !hasRedirect(segment) && !/\s-(exec|delete|i)\b/.test(segment);
}

/**
 * Returns a tool path relative to the working folder with forward slashes, or null when it is outside.
 * @param cwd - the workspace folder
 * @param file - the path from the tool input
 */
export function relativeTo(cwd, file) {
  if (!file) return null;
  const relative = path.relative(path.resolve(cwd), path.resolve(cwd, file)).split(path.sep).join("/");
  return relative.startsWith("..") ? null : relative;
}
