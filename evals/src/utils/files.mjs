// Small file helpers used across the suite.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

/**
 * Reads and parses a JSON file, or returns the fallback when the file is missing.
 * @param filePath - path of the JSON file
 * @param fallback - value returned when the file does not exist
 */
export function readJson(filePath, fallback = undefined) {
  if (!fs.existsSync(filePath)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing file ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

/**
 * Writes a value as pretty JSON, creating the parent folder.
 * @param filePath - destination path
 * @param value - the value to write
 */
export function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Reads a JSON lines file into an array, skipping lines that do not parse.
 * @param filePath - path of the .jsonl file
 */
export function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const rows = [];
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* a line cut by a kill */ }
  }
  return rows;
}

/**
 * Copies a folder tree. Missing sources are treated as empty folders.
 * @param from - source folder
 * @param to - destination folder, created if needed
 */
export function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true, force: true });
}

/**
 * Removes a folder tree that the suite itself created.
 * @param target - absolute path of the folder or file
 */
export function removeCreatedTree(target) {
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/**
 * Lists every file under a folder as paths relative to it, with forward slashes.
 * @param root - the folder to walk
 */
export function listFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

// Folders and files a workspace snapshot leaves out: tool caches a test run writes, git's own
// folder (git status rewrites its index), and pi's PLAN.md, which is the plan itself in the pi
// planning arm (task-3158).
const SNAPSHOT_SKIP_DIRS = new Set([".git", "__pycache__", ".pytest_cache", ".mypy_cache", "node_modules"]);
const SNAPSHOT_SKIP_FILES = new Set(["PLAN.md"]);
const SNAPSHOT_HASH_LIMIT = 4 * 1024 * 1024;

/**
 * Takes a snapshot of a workspace: for every file, its size and a hash of its bytes (size and
 * modification time for a file over 4 MB), keyed by the path relative to the root.
 * @param root - the workspace folder
 */
export function snapshotTree(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SNAPSHOT_SKIP_DIRS.has(entry.name)) walk(full); continue; }
      const relative = path.relative(root, full).split(path.sep).join("/");
      if (SNAPSHOT_SKIP_FILES.has(relative)) continue;
      out[relative] = fileFingerprint(full);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

/**
 * Returns a short fingerprint of one file for a workspace snapshot.
 * @param file - the file path
 */
function fileFingerprint(file) {
  const stat = fs.statSync(file);
  if (stat.size > SNAPSHOT_HASH_LIMIT) return `${stat.size}:m${Math.round(stat.mtimeMs)}`;
  return `${stat.size}:${createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 16)}`;
}

/**
 * Lists the files that were added, removed or changed between two workspace snapshots.
 * @param before - the earlier snapshot
 * @param after - the later snapshot
 */
export function changedFiles(before, after) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => before[name] !== after[name]).sort();
}
