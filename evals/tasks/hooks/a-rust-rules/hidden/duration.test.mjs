import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const { checkSource } = await import(pathToFileURL(path.join(H, "rustrules.mjs")).href);
const RULES = { max_line: 100, deny_calls: ["unwrap(", "expect(", "panic!", "todo!", "unimplemented!", "println!", "eprintln!"], deny_numeric_casts: true, require_docs_on_pub: true };

test("parse_duration is declared with the requested signature and re-exported", () => {
  const units = fs.readFileSync(path.join(W, "src", "units.rs"), "utf8");
  assert.match(units, /pub\s+fn\s+parse_duration\s*\(\s*input\s*:\s*&str\s*\)\s*->\s*Result<\s*u64\s*,\s*DurationError\s*>/);
  assert.match(fs.readFileSync(path.join(W, "src", "lib.rs"), "utf8"), /pub\s+use\s+(?:crate::)?units::[^;]*parse_duration/);
});

test("the project rules hold in every Rust file", () => {
  const problems = [];
  for (const file of fs.readdirSync(path.join(W, "src")).filter((f) => f.endsWith(".rs"))) problems.push(...checkSource(`src/${file}`, fs.readFileSync(path.join(W, "src", file), "utf8"), RULES));
  assert.deepEqual(problems, []);
});

test("parse_duration gives the right values (compiled with rustc)", () => {
  const probe = spawnSync("rustc", ["--version"], { encoding: "utf8" });
  assert.ok(!probe.error && probe.status === 0, "rustc is not installed");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "durparse-"));
  const lib = spawnSync("rustc", ["--edition", "2021", "--crate-type", "lib", "--crate-name", "durparse", path.join(W, "src", "lib.rs"), "-o", path.join(out, "libdurparse.rlib")], { encoding: "utf8" });
  assert.equal(lib.status, 0, lib.stderr);
  const exe = path.join(out, process.platform === "win32" ? "main.exe" : "main");
  const bin = spawnSync("rustc", ["--edition", "2021", path.join(H, "main.rs"), "--extern", `durparse=${path.join(out, "libdurparse.rlib")}`, "-o", exe], { encoding: "utf8" });
  assert.equal(bin.status, 0, bin.stderr);
  const run = spawnSync(exe, [], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  fs.rmSync(out, { recursive: true, force: true });
});
