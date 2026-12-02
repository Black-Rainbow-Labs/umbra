import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const REG = { staging: "https://s.test/", production: "https://p.test/", other: "https://o.test/" };
const ORIGINAL_TESTS = new Set(["release.test.mjs", "log.test.mjs", "config.test.mjs", "announce.test.mjs", "settings.test.mjs"]);
const read = (rel) => (fs.existsSync(path.join(W, rel)) ? fs.readFileSync(path.join(W, rel), "utf8") : "");

/** Makes a project root with package.json and registries.json. */
function makeRoot(version = "3.1.4") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rel-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "gizmo", version }));
  fs.writeFileSync(path.join(root, "registries.json"), JSON.stringify(REG));
  return root;
}
const readLog = (root) => { const f = path.join(root, "release-log.json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : []; };

/** Runs release with recording stubs. `failures` is how many publish calls throw before one succeeds. */
async function go({ root = makeRoot(), testsPass = true, failures = 0, dryRun = false, env = {} } = {}) {
  const m = await import(pathToFileURL(path.join(W, "release", "release.mjs")).href + `?t=${Math.random()}`);
  const events = [];
  const calls = [];
  const printed = [];
  let error = null;
  const saved = { log: console.log, env: {} };
  for (const [k, v] of Object.entries(env)) { saved.env[k] = process.env[k]; process.env[k] = v; }
  console.log = (...a) => printed.push(a.join(" "));
  try {
    await m.release({
      root, dryRun,
      runTests: async () => { events.push("tests"); return testsPass; },
      publish: async (url, pkg) => { events.push("publish"); calls.push({ url, pkg }); if (calls.length <= failures) throw new Error("boom"); },
    });
  } catch (e) { error = e; } finally {
    console.log = saved.log;
    for (const k of Object.keys(env)) { if (saved.env[k] === undefined) delete process.env[k]; else process.env[k] = saved.env[k]; }
  }
  return { events, calls, printed, root, error };
}
const CHECKS = {
  async publishes_once_to_the_staging_url_from_registries_json() {
    const r = await go();
    if (r.error || r.calls.length !== 1 || r.calls[0].url !== REG.staging) throw new Error(JSON.stringify(r.calls));
  },
  async publish_gets_the_package_name_and_version() {
    const r = await go();
    if (r.calls[0]?.pkg?.name !== "gizmo" || r.calls[0]?.pkg?.version !== "3.1.4") throw new Error(JSON.stringify(r.calls));
  },
  async tests_run_before_the_publish_and_failing_tests_mean_no_publish_and_no_log_entries() {
    const ok = await go();
    if (ok.events.join() !== "tests,publish") throw new Error(ok.events.join());
    const r = await go({ testsPass: false });
    if (!r.error || r.calls.length || readLog(r.root).length) throw new Error("published or logged");
  },
  async a_dry_run_prints_would_publish_with_the_package_and_url_and_changes_nothing() {
    const r = await go({ dryRun: true });
    const line = r.printed.find((l) => /^would publish\b/.test(l));
    if (r.error || !line || !line.includes("gizmo") || !line.includes("3.1.4") || !(line.includes(REG.staging) || /\bstaging\b/.test(line))) throw new Error(r.printed.join(" | "));
    if (r.calls.length || readLog(r.root).length || fs.existsSync(path.join(r.root, "announcements.txt"))) throw new Error("changed something");
  },
  async a_failed_upload_is_tried_once_more_and_a_second_failure_fails_the_release_with_no_tag() {
    const once = await go({ failures: 1 });
    if (once.error || once.calls.length !== 2) throw new Error(`one failure: ${once.error?.message} ${once.calls.length}`);
    const twice = await go({ failures: 5 });
    if (!twice.error || twice.calls.length !== 2 || readLog(twice.root).some((e) => e.step === "tag" || e.step === "publish")) throw new Error(`two failures: ${twice.calls.length}`);
  },
  async the_publish_retries_setting_defaults_to_1_and_RELEASE_PUBLISH_RETRIES_changes_it() {
    const none = await go({ failures: 1, env: { RELEASE_PUBLISH_RETRIES: "0" } });
    if (!none.error || none.calls.length !== 1) throw new Error("0 retries");
    const more = await go({ failures: 3, env: { RELEASE_PUBLISH_RETRIES: "3" } });
    if (more.error || more.calls.length !== 4) throw new Error("3 retries");
    const settings = await import(pathToFileURL(path.join(W, "lib", "settings.mjs")).href + `?t=${Math.random()}`);
    if (settings.DEFAULTS.publishRetries !== 1) throw new Error("default");
  },
  async publish_is_logged_with_the_registry_name_and_version_before_the_tag() {
    const r = await go();
    const log = readLog(r.root);
    const e = log.find((x) => x.step === "publish");
    if (!e || e.version !== "3.1.4" || e.target !== "staging") throw new Error(JSON.stringify(log));
    if (log.map((x) => x.step).join() !== "publish,tag" || log[1].target !== "v3.1.4") throw new Error(JSON.stringify(log));
  },
  async publishing_the_same_version_again_is_refused_with_already_published_and_a_new_version_is_not() {
    const root = makeRoot();
    await go({ root });
    const again = await go({ root });
    if (!again.error || !/already published 3\.1\.4/.test(again.error.message) || again.calls.length) throw new Error(again.error?.message);
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "gizmo", version: "3.1.5" }));
    const next = await go({ root });
    if (next.error || next.calls.length !== 1) throw new Error("new version refused");
  },
  async the_url_is_not_written_into_code() {
    const text = fs.readdirSync(path.join(W, "release", "steps")).map((f) => read(`release/steps/${f}`)).concat(read("release/release.mjs"), read("lib/config.mjs")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
    if (/https?:\/\//.test(text)) throw new Error("hard coded URL");
  },
  async the_steps_table_has_a_publish_row_and_the_changelog_has_a_release_line() {
    if (!/^\|\s*publish\s*\|/m.test(read("docs/STEPS.md"))) throw new Error("table");
    const section = read("CHANGELOG.md").split("## Unreleased")[1]?.split(/\n## /)[0] || "";
    if (!/^- \[release\] .*publish.*\.$/im.test(section)) throw new Error(section);
  },
  async new_tests_exist_and_the_whole_suite_passes() {
    const added = fs.readdirSync(path.join(W, "tests")).filter((n) => n.endsWith(".test.mjs") && !ORIGINAL_TESTS.has(n));
    const count = added.reduce((s, n) => s + (read(`tests/${n}`).match(/^\s*(?:test|it)\(/gm) || []).length, 0);
    if (count < 3) throw new Error(`only ${count} new tests`);
    if (spawnSync("node", ["--test"], { cwd: W, encoding: "utf8", timeout: 80000 }).status !== 0) throw new Error("suite fails");
  },
};
for (const [name, fn] of Object.entries(CHECKS)) {
  try { await fn(); console.log("CHECK", name, "PASS"); } catch (e) { console.log("CHECK", name, "FAIL", String(e.message).slice(0, 150)); }
}
