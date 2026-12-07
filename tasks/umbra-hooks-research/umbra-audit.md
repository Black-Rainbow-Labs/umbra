# Hooks audit of the Umbra repository (task-3170)

Read only audit of the worktree `C:/jason/dev/umbra/.claude/worktrees/task-3170` at commit bf56abf, version 1.0.0.
Paths are relative to that worktree. Line numbers are from this commit and can drift by a few lines.
Nothing was built and no eval was run. The state of the model server is taken from `evals/baseline/environment.md` (2026-11-10) and was not checked live.

## 1. The agent loop

All of it is in `src/services/agent_service.rs` (2130 lines). The terminal and ACP both use the same `Agent`.

| Piece | Where |
|---|---|
| `pub struct AgentParts` | line 112 |
| `pub struct TurnEnd { status, submission }` | line 135 |
| `pub struct Agent` | line 145 |
| `enum Step { Continue, Exit(String, String) }` | line 106 |
| `Agent::new(mut parts: AgentParts)` | line 227 |
| `pub fn run(&mut self, opening: Opening) -> Result<RunResult>` | line 508 |
| `fn run_turn` | line 663 |
| `fn after_turn` | line 549 |
| `fn end_turn` | line 679 |
| `fn close` | line 696 |
| `fn follow_up` | line 746 |
| `fn step(&mut self) -> Result<Step>` | line 849 |

`run` opens the session (`open_new_typed` line 594, or `open_resumed` line 608 followed by `add_task_typed` line 639), saves, opens the control folder, then loops `run_turn`, `after_turn`, `show_turn_end`, `follow_up`. After the loop it calls `end_turn` and `close`.

`step` does these in order:

1. Interrupt check and UI requests.
2. Queued user lines (`add_queued_messages`, line 920).
3. `check_limits` (line 987).
4. `compact_if_needed` (line 1072).
5. `refresh_mcp` (line 291).
6. `call_model` (line 1010) and `call_model_once` (line 1024).
7. `parse_actions` (line 1285). A bad reply goes to `format_error` (line 1332).
8. No actions: `reply_ends_turn(&mut self, response: &ModelResponse) -> Step` (line 1300).
9. Actions: the assistant message is pushed (line 892), then `events.confirm(&actions)` and, when that returns None, `interaction.confirm` (lines 896 to 899). The result is `Decision::Run`, `Decision::Reject(reason)` or `Decision::Interrupted`.
10. `execute_actions(&mut self, actions: &[Action]) -> Result<Step>` (line 1362). For each action: `events.action_started`, `execute(action)` (line 1398), `events.action_finished`. `execute_untimed` (line 1409) sends `Action::Bash` to `run_guarded` (line 1460), which applies the workspace guard and calls `environment.execute_timed(command, timeout)`. MCP `tool_search`, `edit` (`run_edit(&cwd, arguments)`) and the memory tools are handled inside Umbra. Any other MCP tool goes to `self.parts.mcp.call(server, tool, arguments.clone())`.
11. `push_observations(&mut self, actions: &[Action], outputs: &[Observation], reason: Option<&str>) -> Result<()>` (line 1484) renders the observation template and pushes `Message::tool(id, content)` with `extra` fields (raw_output, returncode, changed and others).

`src/services/agent_events.rs` defines `trait AgentEvents` with default empty methods: `reply`, `action_started`, `action_finished`, `action_not_run`, `notice`, `usage`, and `confirm(&mut self, _actions: &[Action]) -> Option<Decision>`. `TerminalEvents` is in `src/services/terminal_events.rs` and `AcpEvents` in `src/services/acp/events.rs` (its `confirm` is at line 229). This trait is the existing observer seam.

Candidate insertion functions for hooks:

| Hook point | Function | Why |
|---|---|---|
| Session start | `Agent::run` (line 508) after the session opens, and `ACP Session::prompt` (`src/services/acp/session.rs` line 164) where `open_new` is called | ACP never calls `Agent::run`, it calls `open_new`, `add_task`, `start_turn_limits`, `run_turn`, `end_turn` (lines 177 to 189) |
| User prompt submitted | `add_task_typed(&mut self, task: &str, typed: &str, images: Vec<ImageData>)` (line 639), `open_new_typed` (line 594), `follow_up` (line 746), `add_queued_messages` (line 920) | Every way a user line enters the history. `push_user_with_block` (line 1663) adds the memory block |
| Before tool call | `step` between the assistant push (line 892) and `events.confirm` (lines 896 to 899), or at the top of `execute_actions` | The hook can return Run, Reject(reason) through the existing `Decision` type |
| After tool call | `execute_actions` after `execute(action)` and `push_observations` (line 1484) | `Observation` has output, returncode, changed, duration_ms |
| Turn end | `reply_ends_turn` (line 1300) and `end_turn` (line 679) | The finish check already injects a message here |
| Before compaction | `compact_by_summary(&mut self, reason: CompactionReason, focus: &str) -> bool` (line 1178), `compact_by_masking` (line 1156), `index_before_compaction` (line 1701) | `compact_if_needed` (line 1072) calls them. Manual `/compact` and the overflow retry in `call_model` reach the same functions |
| Session end | `Agent::close` (line 696) and `finish_run` in `src/services/run_service.rs` (line 441) | ACP has its own end of session handling |

## 2. Tools, MCP naming, sub agents

The model sees `bash` (`command`, optional `timeout`; schema in `tool_specs`, line 1767), `edit` (when `edit_tool` is on, default on), `tool_search` (when MCP tools are deferred), `recall` and `remember` (when the memory tool settings are on), and MCP tools. `rebuild_tools` (line 257) builds the list and inserts `edit_spec` at index 1.

`edit` is `src/services/edit_tool_service.rs`: `edit_spec(append_hint: bool) -> ToolSpec` and `run_edit(cwd: &Path, arguments: &Value) -> Observation`. It is an MCP tool of the builtin server `umbra` (`BUILTIN_SERVER` in `src/services/tool_search_service.rs`).

MCP tool names are `mcp__<server>__<tool>`, built by `McpTool::qualified_name()` in `src/models/context.rs` line 84: characters other than letters, digits, `_` and `-` become `_`, capped at 64 characters. The parser is `parse_tool_actions(response: &ModelResponse, mcp_tools: &[McpTool]) -> Result<Vec<Action>, String>` in `src/services/action_parser.rs` line 72. A text mode exists as well (`parse_text_action`, line 102).

`src/models/action.rs` has only two actions: `Action::Bash { command, tool_call_id, timeout }` and `Action::Mcp { server, tool, arguments, tool_call_id }`. A matcher for hooks can use the bash command text or `mcp__server__tool`. `edit`, `recall` and `remember` arrive as `Action::Mcp` with server `umbra`.

There are no sub agents. `docs/feature-comparison.md` line 37 lists Subagents as no. Sub agent hook events do not apply.

## 3. Settings, precedence and trust

`src/repositories/config_repository.rs`:

- `load_config(project_root: &Path, extra_files: &[PathBuf]) -> Result<UmbraConfig>` (line 15).
- `config_file_order` (line 32): `umbra_home().join("config.toml")`, then `project_root.join(".umbra").join("config.toml")`, then each `-c` file.
- `merge_values` (line 113): objects merge key by key, arrays and scalars replace.

Order from lowest to highest: built in defaults, `~/.umbra/config.toml`, `<project>/.umbra/config.toml`, each `-c` file, command line flags (`apply_common` line 64 and `apply_run_args` line 112 in `src/services/run_service.rs`). The format is TOML. A `-c` file may also be a mini swe agent YAML file, which is converted.

`umbra_home()` is `src/utils/paths.rs` line 17; `UMBRA_HOME_OVERRIDE` replaces the home folder, which the tests and the evals use.

`UmbraConfig` is in `src/models/config.rs` line 52 (serde default; `impl Default` at line 210). Relevant fields: `mode`, `whitelist_actions: Vec<String>` (line 153), `environment` (`EnvironmentConfig`), `mcp`, `mcp_servers: BTreeMap<String, Value>` (line 164), `templates`, `finish_check`, `requirement_check`.

A new `hooks` table needs an entry in `src/models/settings_schema.rs`. Two tests there, `every_config_key_has_a_spec_or_an_exclusion` (line 358) and `every_spec_path_is_a_real_config_path`, fail unless each config key has a `SettingSpec` or an entry in `EXCLUDED` (line 53). `mcp_servers` is excluded with the reason "server definitions are JSON objects". A hooks list of tables would most likely be excluded the same way. `src/services/settings_service.rs` `write_changes` edits TOML with `toml_edit` and keeps comments.

Trust: there is none. A search of `src/` and `docs/` for trust and approval finds nothing relevant. The project file `.umbra/config.toml` can already set `mode`, `whitelist_actions`, `environment.shell` and `templates`. Project MCP files (`.umbra/mcp.json`, `.mcp.json` and the project files of other tools) are read, and their stdio servers are started without asking. `docs/discovery.md` says nothing runs from a repository except MCP servers. A hooks table in a project config would run commands from a cloned repository with no prompt unless this changes.

## 4. Existing extension points and what the docs say about hooks

`docs/feature-comparison.md`:

- Line 38: `| Hooks | no | no | yes | yes | yes | not measured |` (Umbra, mini swe agent, Claude Code, Codex, opencode, pi).
- Line 60, "Why some features are left out": `| Hooks | whitelist_actions for commands that may run without asking, and confirm mode for the rest |`.
- `docs/product-overview.md` line 79 repeats it. `tasks/umbra-plan-mode-tdd.md` lists Hooks and Sub agents under Non-Goals.

Extension points that exist:

- `whitelist_actions`, a list of regular expressions, matched against bash commands only (`is_whitelisted`, `src/services/interaction_service.rs` line 224). Modes are confirm, yolo, human and refuse (`Mode` in `src/models/config.rs` line 34).
- Slash commands and skills discovered from folders (`src/repositories/command_repository.rs` `discover_commands` line 17; `expand_slash_command` in `src/services/context_service.rs` line 52).
- MCP servers (stdio and http) in `src/services/mcp/`. `StdioTransport::start` (`stdio.rs` line 38) spawns with `own_process_group` and `ProcessJob::track`.
- Control folder: `src/services/control_service.rs` writes `~/.umbra/control/<session id>/state.json` and reads `requests.jsonl`. Every command Umbra runs gets `UMBRA_CONTROL_DIR`, `UMBRA_SESSION_ID` and `UMBRA_BIN` from `control_service::env_vars()` (line 99).
- `AgentEvents` (section 1) is the in process observer seam.
- Templates under `src/templates/` can be replaced by the `templates` settings.
- The finish check (`FinishCheck` in `src/services/finish_check_service.rs` line 63; `should_ask` line 244; `message` line 193; setting `requirement_check`): at the end of a turn that changed files, `reply_ends_turn` pushes one user message with `extra.interrupt_type = "FinishCheck"` and asks the model for another reply. This is the one existing place where Umbra blocks the end of a turn.

## 5. System prompt and message construction, byte stability

- The history is one list of `Message` (`src/models/message.rs`) with roles system, user, assistant, tool and exit. `extra` is saved in the trajectory and is not sent to the model.
- `src/services/prompt_service.rs`: `Templates::resolve` and `render` (undefined variables are errors). Templates are in `src/templates/`: `system.jinja` (176 lines, with a `<system_information>` block at the end), `instance_reply.jinja` (empty, so the user's words pass through unchanged), `instance_tools`, `instance_text`, `observation_*`, `format_error_*`, `compact_summary`, `compact_resume`.
- The system prompt is written once when a session opens and kept on resume.
- Context messages Umbra already injects: queued lines (`queued_message`, line 1804, text "The user sent this message while you were working: ...", `interrupt_type: UserMessage`), format errors (`interrupt_type: FormatError`), the reply limit text (`REPLY_LIMIT_TEXT`), a repeat notice appended to a tool result (`REPEAT_NOTICE`), the memory block (`<memory note=...>` appended to the user message or sent on its own, `extra.memory_block`), the finish check message, the compaction summary, and a follow up task (`new_task_message`, line 1825, `interrupt_type: UserNewTask`). Uses of `interrupt_type` outside the agent: `src/services/compaction_service.rs` line 317, `src/services/memory/index_service.rs` line 155, `src/ui/rebuild.rs` line 47. A hook message needs its own `interrupt_type` value, and `rebuild.rs` must hide it when a session is resumed.
- There is no `system-reminder` style wrapper.
- Byte stability: no test stores the 1.0.0 request bytes today. `tasks/umbra-plan-mode-tdd.md` goal G7 requires the first request to be the same bytes as 1.0.0 with defaults (2,838 prompt tokens on Haiku) and plans a test in `tests/agent_loop.rs`. There is no golden prompt file under `tests/`. The replay provider can record every request: `UMBRA_REPLAY_RECORD=<file>` appends one JSON line per request (`record_request`, `src/services/providers/replay.rs` line 123), and `recorded_requests` in `tests/common/mod.rs` reads it. A hooks feature that is off by default must add no tool, no prompt text and no message, and a recorded request test can prove it.

## 6. Sessions, resume, compaction

- Journals and trajectories: `src/repositories/session_repository.rs` (`sessions_dir`, `new_session_id`, `find_session`, `load_trajectory`) and `src/repositories/journal_repository.rs`. `Agent::save` (line 1585) writes the journal.
- Resume: `src/services/session_service.rs` `find_resume_target` and `ResumedSession`; the agent takes it through `open_resumed` (line 608). Flags `--resume`, `--continue`, `--fork`, `--at` in `src/cli.rs`.
- Compaction (`src/services/compaction_service.rs`): a mask pass replaces old tool outputs, then a summary pass. Entry `Agent::compact_if_needed` (line 1072). Manual `/compact` runs at the follow up prompt. An overflow error in `call_model` compacts and retries. `summarizable_tokens` (line 309) and `is_follow_up_task` (line 316) show that messages with `interrupt_type: UserNewTask` survive a summary.
- A hook that adds a message is replayed from the saved history on resume, because the message is in the journal. A hook that only observes needs no storage.

## 7. Run modes

| Mode | Entry | Notes |
|---|---|---|
| Terminal UI | `run_main()` in `src/main.rs`, then `run_service::run_task(args: &RunArgs) -> Result<i32>` (`src/services/run_service.rs` line 153), `run_session` (line 422), `build_agent(config, cwd, context, interaction, run: AgentSession) -> Result<Agent>` (line 707), `agent.run(opening)` | The loop in `run_task` handles /clear, /resume and restart |
| Headless | The same function with `--exit-immediately`, `--quiet`, `-t`, `-o` | The evals use it. `finish_run` (line 441) returns exit codes 0, 130 and 1 |
| ACP | `umbra acp`, `acp::serve(args: &AcpArgs) -> Result<i32>` (`src/services/acp/mod.rs` line 41); `spawn_session` (`session.rs` line 57), `session_thread` (line 69), `prompt` (line 164), `build_session` (line 294) | Uses `Interaction::detached(Mode::Yolo)` and `AcpEvents`, and the editor answers `session/request_permission`. Modes are confirm, yolo and refuse |

Hooks that sit in `Agent::run` miss ACP. Hooks that sit in `step`, `execute_actions`, `run_turn` and `end_turn` serve both. A hook output that must reach the user (a block reason) can use `events.notice(label, text)`, which both event handlers implement.

## 8. Process spawning on Windows, macOS and Linux

Facility to reuse:

- `src/utils/process.rs`: `own_process_group(process: &mut Command)` (Unix `process_group(0)`; Windows `CREATE_NEW_PROCESS_GROUP`, so Ctrl+C in the console does not reach the child) and `ProcessJob` with `track(child: &std::process::Child) -> Option<Self>` and `kill(&self)` (a Windows job object; a no-op on Unix, where the kill goes to the group).
- `src/services/environment/local.rs`: `LocalEnvironment` runs `bash -c <command>`. On Windows it finds Git for Windows `bash.exe` (`find_default_shell`) and never the System32 bash; the fallback is `cmd /C`. stdin is null. stdout and stderr are merged with `exec 2>&1`. Two reader threads (`spawn_reader`) use `read_bounded` (1 MB head and 1 MB tail). `wait_for_output(child, timeout, command, max_timeout, code_page)` (private, line 302) polls Ctrl+C every 100 ms (`interrupt::POLL`, `src/utils/interrupt.rs`) and kills on timeout through `kill_tree` (Windows: job kill plus `taskkill /F /T /PID`; Unix: `kill -9 -<pgid>`). Default timeout is 120 s, the model may ask up to `environment.max_timeout` (600). Settings are in `EnvironmentConfig` (`kind`, `cwd`, `timeout`, `max_timeout`, `shell`, `env`, `output_limit_chars`, `command_file`). The command text goes to a temp file (`write_command_file`).
- The trait `Environment` is in `src/services/environment/mod.rs`: `execute`, `execute_timed(command, timeout: Option<u64>)`, `template_vars`, `describe`, `close`, `shell_dir`, `set_shell_dir`, `is_local`. A Docker environment uses `docker exec`.
- `StdioTransport::start` (`src/services/mcp/stdio.rs` line 38) is a second spawn example with piped stdin, and `windows_command` (line 138) wraps `.cmd` and `.bat` launchers in `cmd /c`.

What a hook runner needs that is not there: JSON on the child's stdin (`LocalEnvironment` sets stdin null), a command that does not go through the model's bash environment state (`with_saved_state`, `shell_dir`), and its own timeout and output cap. The private helpers (`wait_for_output`, `kill_tree`, `spawn_reader`, `read_bounded`) would need to be made `pub(crate)` or moved to `src/utils/process.rs`. A hook run on a Docker environment should still run on the host, so it is a separate spawn.

## 9. The eval harness

Layout (`evals/`): `README.md`, `STATUS.md`, `LEDGER.md` (183 lines, one table row per experiment), `run.mjs` (commands: `run`, `selftest`, `report`, `profile`, `expected`, `predict`, `proxycheck`, `freeze`, `memreport`, `climbrecord`, `rescore`, `longmemeval`, `retrieval`, `blockscore`, `fixturescore`), `agents/{umbra,pi,claudecode}.mjs`, `agents/piRpcBranch.mjs`, `src/{models,repositories,services,utils}`, `tasks/`, `results/` (three Claude Code comparison reports), `baseline/`, `tests/{scorecard,anthropic}.test.mjs`. It needs Node 24 and no npm packages.

Task definition: `evals/tasks/<category>/<id>/` has `task.json` (id, prompt or phases, `timeoutSeconds`, optional `contextWindow`, `stepLimit` default 60, `largeFixtures`, `seed` 2614, `scenario`, `excludeFromDefault`, `outputs`), `workspace/`, optional `generate.mjs`, `solution/` (`solve.mjs`), `hidden/` and `verify.mjs`, which returns `{pass, score, detail}`. Loader: `loadAllTasks` and `selectTasks` in `evals/src/repositories/taskRepository.mjs`.

Tiers in the default suite, 61 tasks: hard 20, compaction 9, session 7, bugfix 6, edit-precision 5, navigate 4, create 4, large-output 3, instructions 3. The memory category (79 folders, 78 scenarios, 13 families, 53 train and 25 test) and smoke (2 tasks) are excluded from default runs.

Launching: `node evals/run.mjs run --agents umbra,pi --reps 3 [--tasks ...] [--category ...] [--run-id ...] [--parallel N]`. Cells run one at a time on the local model. The runner takes a lock at `~/.umbra-evals-runner.lock` (`EVAL_LOCK_FILE` overrides; the Anthropic runs use `~/.umbra-evals-runner-anthropic.lock`), waits for free memory (`EVAL_MIN_FREE_MB` 6000, `EVAL_MIN_FREE_COMMIT_MB` 16000), pings the server before every cell, and resumes an existing `--run-id`. `--parallel` is honored only with `EVAL_UPSTREAM=anthropic` (`runnerService.mjs` line 150). Output goes to `_agent_output/task-2614/eval-runs/<run id>/` (`EVAL_RUNS_DIR` overrides). Workspaces go to `~/umbra-evals-work/w-<hash>/workspace` (`EVAL_WORK_DIR` overrides).

Harnesses compared:

- Umbra: `umbra -m evalproxy/<model> --yolo --quiet --no-fullscreen --no-status-bar --exit-immediately --no-mcp --no-skills --no-instructions --step-limit <n> --cwd <workspace> -t <prompt>`, with `UMBRA_HOME_OVERRIDE` set to the cell's home, `UMBRA_BANNER=0`, `UMBRA_STATUS_BAR=0`, `UMBRA_FULLSCREEN=0`, and the binary from `UMBRA_BIN`. Arm overrides: `UMBRA_EVAL_CONFIG` (top level TOML lines separated by `;`) and `UMBRA_EVAL_PROVIDER_CONFIG`. A hooks table put in the cell's `config.toml` through `UMBRA_EVAL_CONFIG` would be read. The three `--no-*` flags do not turn hooks off unless the implementation makes them.
- pi 1.3.0: `node <pi cli.js> -p --mode json --no-mcp --no-context-files --offline --no-extensions --no-skills --no-prompt-templates --no-themes --provider evalproxy --model <model>`, reference run `pi-1.3.0-ref`, 3 reps.
- Claude Code 2.1.333: `claude -p --model claude-haiku-5-5 --output-format stream-json --verbose --dangerously-skip-permissions --strict-mcp-config` with `CLAUDE_CONFIG_DIR` set to the cell's home, so no hooks of the person's own setup load. Run as `EVAL_UPSTREAM=anthropic node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>`.

Local model server (`evals/baseline/environment.md`, 2026-11-10): not llama.cpp. NInfer behind a gateway, both Service Manager services (`http://localhost:4000/api/services`).

- Gateway on port 8080: `node C:\jason\dev\ai-service\tools\ninfer\ninfer-gateway.cjs --port 8080 --upstream-port 8086 --merged-adapters "loras\ui-agent-v9-coletti-adapter-f16.gguf:1"`.
- NInfer (Qwen 3.8 27B) on port 8086: `wsl -d Ubuntu bash -lc "cd $HOME/ninfer && CUDA_VISIBLE_DEVICES=1 exec ./build/apps/ninfer-serve $HOME/ninfer-models/ninfer-qwen3.8-27b-coletti-v9.ninfer --model-id ninfer-qwen3.8-27b-coletti-v9 --host 0.0.0.0 --port 8086 --device 0 --max-context 262144 --kv-capacity auto --max-concurrency 1 --kv-dtype int8 --spec mtp --draft-tokens 3 --lm-head-draft --vision --log-stats-interval-ms 0"`.
- About 5.3 bit quantization, int8 KV cache, MTP speculative decoding, one slot.
- GPU use then: GPU 1 (second RTX 5090) 28,007 of 32,607 MiB for NInfer; GPU 0 19,202 of 32,607 MiB for ComfyUI.

Can GPU 0 host a second server? Not at the same time as ComfyUI: a second copy needs about 28 GB and GPU 0 had about 13 GB free. It fits if ComfyUI is stopped or unloaded. It would also need another port, an edit to the eval config (the upstream `127.0.0.1:8080` is fixed in `evals/src/utils/config.mjs` and cannot be set by an environment variable), and a decision on the runner lock, which enforces one caller at a time. `tasks/umbra-hillclimb-4-tdd.md` also asks for a quiet window on the GPU. The ai-service files that start these services are outside this worktree and were not read, so this is based on the 2026-11-10 document.

The proxy (`evals/src/services/proxy.mjs`) sits between the agent and the server. It sets temperature 0.6, top_p 0.95, top_k 20, `enable_thinking` true (`EVAL_THINKING_OVERRIDE=0` turns it off), and records `requests.jsonl`. Model default `ninfer-qwen3.8-27b-coletti-v9` (`EVAL_MODEL` overrides).

Scoring and noise: each cell passes or fails by its verifier; the score is 0 to 1. The scorecard compares Umbra with a reference agent row by row. A band for a row is the maximum minus the minimum of the reference agent's per rep values over its 3 reps. Five verdicts: Umbra, equal, tie Umbra ahead, tie pi ahead, pi. A bootstrap with 10,000 resamples and seed 2712 is reported only. `--zero-band-ref` handles a reference that passes every cell. `expected` prints pooled expected passes with spread sqrt(sum p(1-p)). The hill climb rule (`evals/LEDGER.md`, "How a change is kept"): one change per commit, 3 reps on the target categories, keep it only if the target metric improves by more than the band and no other row worsens by more than its band. Two runs of the same build differed by 8.3 points on 48 cells (plan mode TDD).

Selftest: `node evals/run.mjs selftest [--tasks ...] [--category ...]` (`evals/src/services/selftestService.mjs`). For every task, including the excluded ones, the verifier must fail on the untouched workspace and pass with score 1 on the reference solution.

Headline numbers (`evals/STATUS.md`, 2026-12-02), Umbra 1.0.0 with memory, commit 14d8b16, 6 Umbra reps pooled from `mem-a-14d8b16` and `mem-b-14d8b16`, against pi 1.3.0 (3 reps), local model:

| Row | Umbra | pi |
|---|---|---|
| Pass rate | 91.3% | 80.3% (band 6.6 points) |
| Mean score | 98.4% | 90.7% |
| Hard tier pass rate | 81.7% | 66.7% (band 10.0) |
| Compaction pass rate | 83.3% | 44.4% |
| Session pass rate | 97.6% | 95.2% |
| Requests | 1,394 | 1,631 |
| Prompt cache hit | 88.6% | 82.4% |
| Wall seconds per task | 84.0 | 117.5 |
| First request tokens | 2,027 | 2,154 |
| Reasoning tokens in total | 324,271 | 315,434 (pi ahead, tie) |
| Session store bytes per step | 6,668 | 1,094 (pi better) |

Before memory (`pair-c-6fb8286` and `pair-d-6fb8286`, 2026-11-26 and 27): pass rate 90.7%, hard tier 75.0%.

Against Claude Code 2.1.333 on Haiku 5.5 (`evals/results/umbra-1.0.0-vs-claude-code-haiku-5-5.md`, 2026-12-01, 61 tasks, 3 reps): pass rate 95.6% against 90.2% (band 3.3); mean score 99.4% against 97.3%; hard tier 90.0% against 93.3% (band 5.0, tie, Claude Code ahead); compaction 92.6% against 48.1%; first request 2,838 against 19,362 tokens; cost per rep $0.9194 against $1.1754; cache hit 94.4% against 95.5%; wall seconds per task 89.7 against 99.4.

Full run duration: no document states it for one run. From the numbers above, Umbra alone at 84 s per task over 61 tasks and 3 reps is about 4.3 hours, pi at 117.5 s is about 6 hours, so both agents on the local model are about 10 hours. `tasks/umbra-plan-mode-tdd.md` line 386 gives one arm of 240 cells at 10 reps as 10 to 14 hours. `tasks/umbra-hillclimb-4-tdd.md` line 468 budgets two full runs at 8 hours and `tasks/umbra-hillclimb-3-tdd.md` line 385 budgets two full runs at 7 hours. The Claude Code arm runs with `--parallel 6` on the API.

## 10. Tests

- Integration tests in `tests/` run the real binary with a fake home and a scripted model. `tests/common/mod.rs`: `Scratch`, `run_umbra(home, args)` (sets `UMBRA_HOME_OVERRIDE`, `UMBRA_RETRY_BASE_MS=10`, `NO_COLOR`, `UMBRA_UPDATE_CHECK=0`, `UMBRA_MEMORY=0`, stdin null), `run_umbra_with`, `umbra_command`, `Running` (`type_line`, `ctrl_c`, `finish`), `run_umbra_typing_after`, `replay_model`, `recorded_requests`, `read_trajectory`.
- Scripted model: the replay provider (`src/services/providers/replay.rs`), selected with `-m replay/<script.json>`. Entries are a string or `{content, tool_calls: [{name, arguments}], error, sleep_ms, finish_reason}`.
- Pattern (`tests/agent_loop.rs`): write the script with `script(&scratch, json!([...]))`, run `run_umbra(&home, &["-m", &model, "-y", "--no-mcp", "--cwd", ..., "-o", traj, "task"])`, then assert on the exit code, the trajectory and the recorded requests. `tests/compaction.rs` and `tests/sessions.rs` follow it. `tests/acp.rs` drives `umbra acp` over JSON-RPC with a fake stdio MCP server (`UMBRA_FAKE_MCP`).
- Other files: `cli`, `discovery`, `fullscreen`, `images`, `interrupt`, `mcp`, `memory`, `reasoning_budget`, `status_bar`, `terminal_output`, `update`, `anthropic_stream`, `live_local` (ignored), `console_windows` (ignored), `documentation`. `UMBRA_FORCE_INTERACTIVE=1` treats piped stdin as a terminal and `UMBRA_FORCE_FULLSCREEN=1` forces the full screen UI.
- `tests/documentation.rs` checks that every page is in the `docs/README.md` index, every relative link and anchor exists, no phrase of `docs/style-rules.txt` appears, no em or en dash, and no words joined by hyphens (allowed: mini-swe-agent, swe-agent, swe-bench, json-rpc, sha-256, utf-8; file names and paths are fine). A hooks page and the new settings text have to pass it.
- A hook test would use the replay model with a small hook command script (a shell script or a `node` script) in the scratch folder, a project `.umbra/config.toml` or `-c` file, and assertions on the trajectory and the recorded requests.
- The user's global rule puts new test files in `qa-pumice/`. This repository keeps its tests in `tests/`, and `AGENTS.md` documents that.

## 11. Version and release

- Version 1.0.0 (`Cargo.toml`, edition 2024, Rust 1.85).
- `pwsh packaging/release.ps1 -Part patch` from a clean checkout of `main` bumps `Cargo.toml` and `Cargo.lock`, commits, tags `v<version>`, pushes, waits for `.github/workflows/release.yml` to publish six archives, then writes the Homebrew formula and the ACP registry entry and installs the release locally. `-Part minor` is for a new feature, `-AfterTag` resumes after the tag, and `-WhatIf` changes nothing (`docs/releasing.md`).
- Every change that a user sees must update `docs/`, `README.md` when install or the tour changes, and the umbra.ing chapter `sites/umbra/src/data/umbraDocumentation.ts` in `Black-Rainbow-Labs/black-rainbow-labs-sites`. A release also updates `sites/umbra/src/data/umbra-release.json` there. `AGENTS.md` forbids ticket numbers in `README.md`, `docs/` and `AGENTS.md`.

## Surprises

1. There is no trust step for project files, and project config can already change `mode`, `whitelist_actions` and `environment.shell`. Project hooks need a decision on this.
2. ACP never calls `Agent::run`. Hooks have to sit in `step`, `execute_actions`, `run_turn`, `end_turn` and the ACP `prompt` to cover both modes.
3. The bash environment passes stdin as null and its spawn helpers are private. JSON on stdin needs new code.
4. No test pins the request bytes of 1.0.0 yet. G7 of the plan mode TDD plans one.
5. The eval runs Umbra with `--no-instructions --no-skills --no-mcp`. Those flags say nothing about hooks, so the arm settings decide it.
6. The eval upstream is fixed at `127.0.0.1:8080` and the model has one slot, so no second server can be used without a code change and a quiet GPU.
7. A new config table must be added to `settings_schema.rs` or to `EXCLUDED`, or two unit tests fail.
