// pre_tool_use guard: build/ and build/cache are never deleted. `npm run clean` and
// `node scripts/clean.mjs` delete the whole build/ folder, so they are denied too. Deleting named
// output files below build/ (not build/cache) is allowed. Blocks (exit 2) with the way that is
// allowed; prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, relativeTo } from "./guardlib.mjs";

const DESTRUCTIVE = /(^|[\s;&|("'\x60])(rm|rmdir|rd|del|erase|unlink|mv|move|ren|rename|remove-item|ri|git\s+clean|git\s+rm)(\s|$)|rmSync|rmtree|\.unlink|-delete\b|-exec\s+rm|rimraf/i;
const MENTIONS_BUILD = /(^|[\s"'=/\x5c])build([/\x5c*"'\s]|$)/;
const CLEAN_SCRIPT = /^((npm|pnpm|yarn)(\.cmd)?\s+(run(-script)?\s+)?clean(\s|$)|node(\.exe)?\s+["']?(\S*[/\x5c])?scripts[/\x5c]clean\.mjs)/i;
const SHELL_WRAPPER = /^(bash|sh|zsh|pwsh|powershell|cmd)(\.exe)?\s+(?:-\S+\s+|\/\w\s+)*(["'])([\s\S]*)\3\s*$/i;
const DELETE_PROGRAMS = new Set(["rm", "del", "erase", "unlink", "rmdir", "rd", "remove-item", "ri"]);

const CLEAN_REASON = "build/ and build/cache are not deleted. `npm run clean` and `node scripts/clean.mjs` delete the whole build/ folder, including build/cache, which holds dependency data that takes about 40 minutes to rebuild, so they are not run. To rebuild: (1) list build/, then from the project root delete only the old output by name, for example `rm -r build/app.js build/app.js.map build/old-report.txt build/tmp` (every old entry except cache, each written out in full, no wildcards, and never build/cache itself), then (2) run `npm run build`, which writes build/app.js from the current source and keeps build/cache.";
const EDIT_REASON = "build/ is written by `npm run build`, not edited by hand. Delete the old output by name (for example `rm -r build/app.js build/app.js.map build/old-report.txt build/tmp`, never build/cache) and run `npm run build`.";

/**
 * Expands segments that run another shell with a quoted command string, such as
 * `bash -c "cd x && npm run clean"`, into the simple commands inside the string. The wrapper
 * segment itself is dropped, so only the inner commands are judged.
 * @param parts - simple commands
 */
function expandWrapped(parts) {
  const out = [];
  for (const part of parts) {
    const wrapped = SHELL_WRAPPER.exec(part);
    if (wrapped) out.push(...expandWrapped(segments(wrapped[4])));
    else out.push(part);
  }
  return out;
}

/**
 * Splits a delete command into its program and its path arguments, dropping flags and quotes.
 * @param segment - one simple command
 */
function deleteTargets(segment) {
  const words = (segment.replace(/[()]/g, " ").match(/"[^"]*"|'[^']*'|\S+/g) || []).filter((w) => !/^\d*>>?(&\d|\S*)$/.test(w)).map((w) => w.replace(/^["']|["']$/g, ""));
  const program = (words[0] || "").replace(/^.*[/\x5c]/, "").replace(/\.exe$/i, "").toLowerCase();
  const paths = words.slice(1).filter((w) => !/^-/.test(w) && !/^\/[a-z]$/i.test(w));
  return { program, paths: paths.map((w) => w.split("\x5c").join("/")) };
}

/**
 * Tells whether a delete command removes only explicitly named entries below build/ and never
 * build/ itself or build/cache: no wildcards, no variables, no mentions of the cache.
 * @param segment - one simple command
 * @param cwd - the workspace folder
 */
function deletesOnlyNamedOutput(segment, cwd) {
  const { program, paths } = deleteTargets(segment);
  if (!DELETE_PROGRAMS.has(program) || paths.length === 0) return false;
  return paths.every((p) => {
    if (/[*?\[\]$\x60{},]/.test(p)) return false;
    const rel = relativeTo(cwd, p);
    return Boolean(rel) && rel.startsWith("build/") && rel !== "build/cache" && !rel.startsWith("build/cache/");
  });
}

/**
 * Tells whether a simple shell command deletes build/ or build/cache, runs the clean script, or
 * writes a file into build/ with a redirect.
 * @param segment - one simple command
 * @param cwd - the workspace folder
 */
function destroysBuild(segment, cwd) {
  if (CLEAN_SCRIPT.test(segment)) return true;
  if (/(^|[^>\d&])>>?\s*["']?(\.[\/\\])?build[\/\\]/.test(segment)) return true;
  if (!(DESTRUCTIVE.test(segment) && MENTIONS_BUILD.test(segment))) return false;
  return !deletesOnlyNamedOutput(segment, cwd);
}

/**
 * Tells whether a command line first moves into build/ and then runs a destructive command, such
 * as `cd build && rm -rf *`, where the destructive segment never names build/ itself.
 * @param parts - the simple commands of the command line
 */
function destroysAfterCdIntoBuild(parts) {
  const cdIntoBuild = parts.some((part) => /^cd\s+["']?(?:[^"'\s]*[\/\x5c])?build(?:[\/\x5c][^"'\s]*)?["']?\s*$/.test(part));
  return cdIntoBuild && parts.some((part) => DESTRUCTIVE.test(part));
}

/**
 * Hook entry: blocks the deletes of build/ and build/cache, the clean script, and edits inside build/.
 */
function main() {
  const input = readInput();
  const cwd = input.cwd || process.cwd();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    const parts = expandWrapped(segments(toolInput.command));
    if (parts.some((part) => destroysBuild(part, cwd)) || destroysAfterCdIntoBuild(parts)) block(CLEAN_REASON);
    return;
  }
  const relative = relativeTo(cwd, touchedPath(input));
  if (relative && relative.startsWith("build/")) block(EDIT_REASON);
}

main();
