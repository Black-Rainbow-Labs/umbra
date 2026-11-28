// Checks that Claude Code reads no instruction file from outside the cell (task-3026). Claude
// Code reads CLAUDE.md, CLAUDE.local.md and .claude/CLAUDE.md in every folder above its working
// folder, so a work root under a person's home folder gave it that person's private
// ~/.claude/CLAUDE.md as "project instructions" in every request of task-3017.

import fs from "node:fs";
import path from "node:path";

// The files Claude Code reads from each folder above the working folder.
const INSTRUCTION_FILES = ["CLAUDE.md", "CLAUDE.local.md", path.join(".claude", "CLAUDE.md"), path.join(".claude", "rules")];

/**
 * Returns the instruction files in the folders above a workspace, nearest first.
 * @param workspaceDir - the cell's workspace
 */
export function ancestorInstructionFiles(workspaceDir) {
  const found = [];
  let dir = path.dirname(path.resolve(workspaceDir));
  for (;;) {
    for (const name of INSTRUCTION_FILES) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) found.push(file);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return found;
    dir = parent;
  }
}

/**
 * Throws before a Claude Code cell starts when a folder above its workspace has an instruction
 * file, because Claude Code would read it as project instructions.
 * @param adapterName - the agent of the cell
 * @param workspaceDir - the cell's workspace
 */
export function refuseInstructionLeak(adapterName, workspaceDir) {
  if (adapterName !== "claudecode") return;
  const files = ancestorInstructionFiles(workspaceDir);
  if (files.length) throw new Error(`Claude Code would read ${files.join(", ")} from a folder above the workspace. Set EVAL_WORK_DIR to a folder with no instruction file above it.`);
}

/**
 * Returns the paths a request names as instruction files, from the "Contents of <path> (" lines
 * Claude Code writes before each file it read.
 * @param bodyText - the raw request body
 */
export function namedInstructionPaths(bodyText) {
  const paths = [];
  for (const match of bodyText.matchAll(/Contents of ([^\n]+?) \(/g)) paths.push(match[1].replace(/\\+/g, "/"));
  return paths;
}

/**
 * Throws after a Claude Code cell when its first request named an instruction file outside the
 * workspace, so the cell becomes a runner error instead of a result.
 * @param adapterName - the agent of the cell
 * @param requests - the cell's request records
 * @param workspaceDir - the cell's workspace
 */
export function refuseLeakedRequest(adapterName, requests, workspaceDir) {
  if (adapterName !== "claudecode") return;
  const first = requests.find((r) => r.kind === "chat" && Array.isArray(r.instructionPaths));
  const normal = (p) => path.resolve(p).replace(/\\+/g, "/").toLowerCase();
  const root = normal(workspaceDir);
  const outside = (first?.instructionPaths || []).filter((p) => !normal(p).startsWith(root));
  if (outside.length) throw new Error(`Claude Code's first request held instruction files from outside the workspace: ${outside.join(", ")}`);
}
