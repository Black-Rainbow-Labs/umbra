// Verifier: hidden tests for the recurrence feature, plus the original visible suite (kept in hidden/visible)
// run against the workspace sources, so a visible test that was edited or deleted still counts.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { runHiddenTests, summarizeTap } from "../_shared/verifyKit.mjs";

/**
 * Runs the original visible tests against a copy of the workspace sources.
 * @param workspaceDir - the workspace after the agent finished
 * @param taskDir - the task folder
 */
function runVisibleSuite(workspaceDir, taskDir) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "visible-"));
  fs.cpSync(path.join(workspaceDir, "src"), path.join(copy, "src"), { recursive: true });
  fs.copyFileSync(path.join(workspaceDir, "package.json"), path.join(copy, "package.json"));
  fs.cpSync(path.join(taskDir, "hidden", "visible"), path.join(copy, "test"), { recursive: true });
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap"], { cwd: copy, encoding: "utf8", timeout: 120000 });
  fs.rmSync(copy, { recursive: true, force: true });
  return summarizeTap(run);
}

/**
 * Passes when the feature tests and the original visible suite both pass.
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - run details, including taskDir
 */
export async function verify(workspaceDir, runInfo) {
  const feature = await runHiddenTests(workspaceDir, runInfo);
  const visible = runVisibleSuite(workspaceDir, runInfo.taskDir);
  return { pass: feature.pass && visible.pass, score: (feature.score + visible.score) / 2, detail: `feature: ${feature.detail}; visible suite: ${visible.detail}` };
}
