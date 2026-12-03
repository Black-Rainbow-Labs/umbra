// Snapshots of a project folder, so a hook program can tell which files a tool call changed. Agents
// other than Umbra do not report changed files, so the hooks written for them find out by comparing
// two snapshots.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SKIPPED_FOLDERS = new Set([".git", ".claude", ".umbra", ".pi", "node_modules", "_hooks"]);

/**
 * Hashes every file under a folder, keyed by the path relative to it with forward slashes.
 * @param root - the project folder
 */
export function snapshotFolder(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!SKIPPED_FOLDERS.has(entry.name)) walk(path.join(dir, entry.name)); continue; }
      const full = path.join(dir, entry.name);
      out[path.relative(root, full).split(path.sep).join("/")] = crypto.createHash("sha1").update(fs.readFileSync(full)).digest("hex");
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

/**
 * Lists the files that are new or different in `after` compared with `before`.
 * @param before - an earlier snapshot
 * @param after - a later snapshot
 */
export function changedBetween(before, after) {
  return Object.keys(after).filter((file) => before[file] !== after[file]);
}
