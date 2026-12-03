# Umbra hooks TDD

Written for task-3170 on 2026-12-02. Umbra version at the time: 1.0.0, commit bf56abf.

This document designs a hooks feature for Umbra, the evals that judge it, and the hill climb that
has to reach the goals. It is built from two research files in `tasks/umbra-hooks-research/`:

- `web-research.md`: how Claude Code, pi, Codex, opencode, Gemini CLI, Cursor, Cline, Copilot, Amp,
  Goose and Qwen Code do hooks, the problems people report, and the measured evidence.
- `umbra-audit.md`: the Umbra functions, settings, process code and eval harness that hooks touch,
  with line numbers.

Read both before changing code. Line numbers below come from the audit and can drift.

## Words used in this document

| Word | Meaning |
|---|---|
| Hook | A command the person configures. Umbra runs it at a fixed point of the agent loop, sends it a JSON description of what is happening, and acts on its answer |
| Event | One of the fixed points, such as `pre_tool_use` |
| One shot hook | A hook that is started as a new process for every event |
| Persistent hook | A hook process that Umbra starts once per session and sends one JSON line per event |
| Trusted hook | A hook from the person's own files, or a project hook the person approved |
| Scripted model | A fake model server that returns a fixed list of replies, so a run is the same every time |
| Conformance scenario | One small test with a hook setup, a scripted model and an expected result that a program can check |
| `hooks` tier | The new eval tier of real tasks where a hook can change the result |
| Arm | One configuration of one agent that is run on a tier |
| Noise band | How much the same build differs between two runs of the same tier |

## What the research says

### What every product does

Eleven products were read. Every one can block a tool call from a hook and add text to the model's
context. Nine can change a tool call's input. Three kinds of hook exist: a command that reads JSON
on stdin (Claude Code, Codex, Gemini CLI, Cursor, Copilot, Goose, Qwen Code), a function loaded
into the agent's own process (pi, opencode, Cline, Amp), and an HTTP request or a model prompt
(Claude Code, Copilot, Qwen Code). Claude Code has 34 events. pi has about 40.

pi has no command hooks. A pi extension is TypeScript in the agent process. It can do things a
command cannot: replace the whole message list before each model call, replace compaction, add
tools, and show prompts. It costs nothing to call. It has one language, and no isolation from the
person's credentials.

### What goes wrong in other products

These are the reported problems the design has to avoid. Sources are in `web-research.md`
section 10.

| Problem | Example |
|---|---|
| A hook fails inside its own script and nobody is told | Claude Code issue 68970: hooks did their job 13 times out of about 1,091 on Windows. The scripts failed on the working directory, on GBK output encoding and on a 5 second timeout. Nothing was shown |
| Valid JSON output is ignored with no message | A shell profile prints a line before the JSON. A field sits at the wrong level. Both are read as plain text and dropped |
| Exit codes mean different things in each product | Exit 1 does not block in Claude Code. Copilot, Gemini CLI and Goose each differ |
| A repository's hooks run on a machine that never approved them | Check Point's report on Claude Code project files. `claude -p` still runs project hooks with no approval step |
| The model goes around a block | Claude Code issue 29709: blocked three times by a hook on the Edit tool, the model wrote the file with `sed -i` through Bash |
| A stop hook loops | Claude Code issue 55754: about 50 minutes and more than 100 turns, the whole session quota |
| Every hook is a new process | Claude Code issue 26521: about 210 ms per hook on Windows through WSL, about 70 ms with native Python, several hooks per tool call |
| Hooks do not fire in some code paths | Reports for sub agents in Claude Code and for batched tool calls in opencode |
| Windows is an afterthought | Most products document no Windows behavior. Hooks need bash, paths arrive as `/c:/...`, and the Microsoft Store `python3` stub exits without running |
| No way to test a hook | No product has a command that runs a hook with a sample event and prints what the agent would do |

### What is measured, and what is not

- SWE-agent (arXiv 2405.15793): an edit command that rejects an edit failing a linter resolves
  18.0% of a SWE-bench Lite subset. Without the linter it resolves 15.0%. After one failed edit the
  chance of ever succeeding drops from 90.5% to 57.2%.
- Self-Debugging (arXiv 2304.05128): unit test feedback improves accuracy by up to 12%.
- A policy enforcement study (arXiv 2603.18059): blocking by policy raised violations prevented
  from 0.000 to 0.681, and task success fell from 0.356 to 0.067. A block with no useful reason
  costs the task.
- Nobody has published a controlled comparison of an agent with a post tool or stop hook against
  the same agent without it. Nobody has published a benchmark of hooks themselves: whether they
  fire every time, how long they add, and whether a block holds in every code path.

So the two things this ticket has to build to know whether Umbra's hooks are better are a
conformance and overhead benchmark that runs on several agents, and a tier of tasks where a hook
can change the result.

### What Umbra has today

- No hooks. `docs/feature-comparison.md` line 38 lists Hooks as no, and line 60 gives
  `whitelist_actions` and confirm mode as the reason.
- Two tools the model always has: `bash` and `edit`. MCP tools are named `mcp__<server>__<tool>`.
  There are no sub agents.
- One existing place where Umbra refuses to end a turn: the finish check in `reply_ends_turn`
  (`src/services/agent_service.rs` line 1300).
- No approval step for project files. A project `.umbra/config.toml` can already set `mode` and
  `whitelist_actions`.
- `merge_values` in `src/repositories/config_repository.rs` replaces arrays, so a project file's
  list would replace the person's list.
- The bash tool's process code gives the child no stdin, and its helpers are private.
- ACP never calls `Agent::run`. It calls `open_new`, `add_task`, `run_turn` and `end_turn`.
- The 61 task suite: Umbra 1.0.0 passes 91.3% on the local model against pi 1.3.0 at 80.3%, and
  95.6% on Haiku 5.5 against Claude Code 2.1.333 at 90.2%.

## Goals

The goals are the only end of the implementation ticket. Finishing every step of the opening plan
with a goal unmet is not completion.

| Goal | What is measured | Met when |
|---|---|---|
| G1 Conformance | The conformance scenarios, run on Umbra, Claude Code and pi with the scripted model | There are at least 45 scenarios in the groups listed below. Umbra passes all of them on Windows, macOS and Linux. No scenario exists that another agent passes and Umbra fails. Umbra's pass count is higher than every other agent's |
| G2 Overhead | `hookbench` on this PC, scripted model, median added time per tool call over 5 runs of 50 tool calls | (a) No hooks configured: zero hook processes, and no more than 1 ms added against 1.0.0. (b) One native one shot hook on `pre_tool_use` and one on `post_tool_use`: Umbra adds no more than Claude Code adds with the same two hooks, and no more than 30 ms per hook. (c) The same two hooks as persistent hooks: no more than 5 ms per hook |
| G3 Hooks help | `hooks` tier on the local model, Umbra with the task's hooks against Umbra without them, 5 reps | The pass rate with hooks is higher, and the paired bootstrap 95% interval of the difference is above zero |
| G4 Better than pi | `hooks` tier on the local model, Umbra with hooks against pi 1.3.0 with the equivalent extension, 5 reps | The scorecard verdict on pass rate is `Umbra`, and no group of the tier has the verdict `pi` |
| G5 Better than Claude Code | `hooks` tier on Haiku 5.5, Umbra with hooks against Claude Code with the equivalent hooks, 5 reps | The scorecard verdict on pass rate is `Umbra` or `tie Umbra ahead`, and no group of the tier has the verdict for Claude Code |
| G6 No regression | The 61 task suite on the local model with no hooks configured, 3 reps, against the current `main` build. A recorded request test | No scorecard row is worse than the reference by more than its band. With no hooks configured, every request has the same bytes as the build before this change |
| G7 Safety | Conformance groups Trust and Stop | A project hook never runs before it is approved, in the terminal, with `-t` and under ACP. A stop hook can never hold a turn open past the cap |
| G8 Shipped | The release | Docs, the umbra.ing chapter and the feature comparison are updated in the same commit as the code, and the change is released with `pwsh packaging/release.ps1 -Part minor` |

If the evidence says a goal cannot be met as written, the implementation ticket asks Fable with the
`fable-advice` skill, follows the answer, and keeps working. It does not ask Jason and it does not
go to `agent_done` with a goal unmet.

## Non-Goals

- Hooks written as functions loaded into Umbra's process. Persistent hooks give most of the speed
  with any language. Replacing the message list or compaction from a hook is left out.
- HTTP hooks, hooks that are a model prompt, and hooks that are an agent.
- Sub agent events. Umbra has no sub agents.
- Changing any default of a session that has no hooks. No new tool, no new prompt text.
- A hook marketplace or plugins that bring hooks.

## Design

### Principles

Each principle answers one of the reported problems.

1. **Every hook run is recorded and every failure is shown.** A hook that cannot start, times out,
   exits with an unexpected code or prints output Umbra cannot read produces one notice on the
   screen and one record in the session. Nothing is ignored without a message.
2. **A person can test a hook without a model.** `umbra hooks test` runs the hooks that match a
   sample event and prints the input, the output and what Umbra would do.
3. **Project hooks need approval in every run mode.** This includes `-t` and ACP.
4. **No shell is started unless the person asks for one.** A hook given as a list of arguments is
   started directly. No profile is read, so no profile can print before the JSON.
5. **A session with no matching hook starts no process.** Matching happens inside Umbra.
6. **A block always carries a reason the model can act on.** The policy study above shows what a
   bare block costs.
7. **Hooks see every way a file can change.** A matcher on changed paths works for `edit`, for
   `bash` and for MCP tools, because it uses the list of changed files Umbra already computes.
8. **A stop hook cannot loop.** The cap is in Umbra and does not depend on the hook's own code.
9. **The same code path serves the terminal, `-t` and ACP.**
10. **Hook text never changes an earlier message.** It is added to the newest message only, so the
    prompt cache is kept.

### Events

| Event | Fires | The hook can |
|---|---|---|
| `session_start` | After a session opens, is resumed, or is cleared. `source` is `new`, `resume` or `clear` | Add context to the first user message. Set environment variables for later commands |
| `user_prompt_submit` | Each time a user line enters the history: the first task, a follow up, a queued line | Block the line with a reason shown to the person. Add context to that message |
| `pre_tool_use` | After the model's reply is parsed and before the approval step, once per tool call | Allow, deny or ask. Replace the tool input. Add context |
| `post_tool_use` | After a tool call returns, once per tool call. The input has the exit code, the output, the duration and the changed files | Add feedback for the model. Replace the output the model sees |
| `pre_compact` | Before a mask pass or a summary pass. `trigger` is `auto`, `manual` or `overflow` | Add focus text for the summary. Block a manual compaction |
| `post_compact` | After compaction | Add context to the message after the summary |
| `stop` | When the model's reply has no tool call and the finish check has nothing more to ask | Block the end of the turn with feedback, up to the cap |
| `notification` | When Umbra starts waiting for the person: an approval prompt, or the end of a turn in the terminal | Nothing. It is for desktop notices |
| `session_end` | When the session closes. `reason` is `exit`, `interrupt`, `limit` or `error` | Nothing |

Event names in the configuration are lower case with underscores. The `hook_event_name` field of
the input uses the Claude Code spelling (`PreToolUse`, `PostToolUse`, `UserPromptSubmit`,
`SessionStart`, `Stop`, `PreCompact`, `PostCompact`, `Notification`, `SessionEnd`), so a script
written for Claude Code finds the fields it expects.

### Configuration

Hooks are TOML in the same files as every other setting.

```toml
[hooks]
enabled = true            # false turns every hook off; --no-hooks does the same for one run
max_stop_blocks = 3       # how many times in a row stop hooks may hold one turn open
output_limit_chars = 4000 # the most hook text that one event adds to the model's context

[[hooks.pre_tool_use]]
name = "no push"
tool = "bash"                       # a tool name, "edit", "mcp__server__tool", or a glob
command = "git\\s+push"             # a regular expression on the bash command text
run = ["node", "tools/no-push.js"]  # a list is started directly, with no shell
timeout = 10                        # seconds; the default is 60

[[hooks.post_tool_use]]
name = "check python"
paths = ["**/*.py"]                 # matches when the tool call changed a file with this glob
run = "ruff check --quiet $UMBRA_CHANGED_FILES"   # a string runs in the bash tool's shell
on_error = "warn"                   # "warn" is the default; "block" treats a hook failure as a block

[[hooks.stop]]
name = "tests pass"
run = ["python", "-m", "pytest", "-q"]
when_changed = true                 # only when the turn changed files

[[hooks.post_tool_use]]
name = "audit"
run = ["node", "tools/audit.js"]
background = true                   # started and not waited for; its output has no effect

[[hooks.pre_tool_use]]
name = "policy"
run = ["python", "tools/policy.py"]
persistent = true                   # one process per session, one JSON line per event
```

Rules:

- **Hook lists from different files are joined, never replaced.** `merge_values` replaces arrays,
  so hooks are read by their own loader, `load_hooks`, which reads the `hooks` table of each file
  in the order user file, project file, each `-c` file, and keeps the source file of each hook.
  The scalar settings under `[hooks]` merge like any other setting.
- A hook with no matcher matches every event of its kind.
- `tool` is matched against `bash`, `edit`, or the full `mcp__server__tool` name. `command` only
  applies to `bash`. `paths` applies to `post_tool_use` and `stop` (files changed) and to
  `pre_tool_use` for `edit` (the file about to change).
- Matchers are compiled once when the session opens. A bad regular expression or glob is reported
  at startup with the file and the hook name, and that hook is off.
- Hooks are read once when a session opens. Changing a config file during a session has no effect
  until the next session, and Umbra shows a notice if a tool call changed a file that defines
  hooks.
- The `hooks` lists go in `EXCLUDED` in `src/models/settings_schema.rs` with a reason, as
  `mcp_servers` does. The three scalars get a `SettingSpec` each.
- New flags: `--no-hooks` and `--trust-project-hooks`.

### Approval of project hooks

Hooks from `~/.umbra/config.toml`, from a `-c` file and from the command line are trusted. Hooks
from `<project>/.umbra/config.toml` are trusted only when their approval is recorded.

- The record is `~/.umbra/trusted-hooks.json`: for each project folder, the SHA-256 of the
  project's hook definitions in a canonical form.
- In the terminal, a session that finds project hooks with no matching record shows each hook's
  event, matcher and command, and asks once: run them, or skip them for this session. Approval
  writes the record.
- With `-t` and under ACP there is nobody to ask. The hooks are skipped and one notice says so and
  names the command that approves them: `umbra hooks trust`. `--trust-project-hooks` approves for
  one run without writing the record.
- Any change to the project's hook definitions changes the hash, and the hooks are unapproved
  again.
- The `edit` tool refuses to write a file that defines hooks for the running session. A `bash`
  command that changes one is caught by the changed files list and produces the notice above. The
  new content is unapproved, so it does not run.

This is stricter than Claude Code, which runs project hooks under `-p` with no approval.

### What a hook receives

One JSON object on stdin, UTF-8, followed by a newline.

Every event:

```json
{
  "hook_event_name": "PreToolUse",
  "hook_name": "no push",
  "session_id": "20261202-1432-ab12",
  "cwd": "C:\\work\\app",
  "project_dir": "C:\\work\\app",
  "transcript_path": "C:\\Users\\me\\.umbra\\sessions\\...\\trajectory.json",
  "run_mode": "terminal",
  "permission_mode": "confirm",
  "model": "local/qwen",
  "umbra_version": "1.1.0"
}
```

Added by event:

- `pre_tool_use`: `tool_name`, `tool_input`, `tool_call_id`.
- `post_tool_use`: those three, and `tool_response` with `output`, `returncode`, `duration_ms`,
  `changed_files` and `timed_out`.
- `user_prompt_submit`: `prompt`.
- `session_start`: `source`.
- `pre_compact` and `post_compact`: `trigger`.
- `stop`: `stop_hook_active` (true when a stop hook already held this turn open), `blocks_so_far`,
  `changed_files` for the turn, `last_assistant_message`.
- `session_end`: `reason`.
- `notification`: `message`, `kind`.

Environment variables: `UMBRA_PROJECT_DIR`, `UMBRA_HOOK_EVENT`, `UMBRA_CHANGED_FILES` (paths
separated by spaces, quoted for the shell, only where the event has changed files), and the three
every command already gets from `control_service::env_vars()`. `PYTHONUTF8=1` is set so a Python
hook on Windows reads and writes UTF-8.

Paths are in the form the operating system uses. On Windows they are `C:\...`, never `/c:/...`.

### What a hook answers

**Exit code.**

| Exit code | Meaning |
|---|---|
| 0 | Success. Stdout is read as below |
| 2 | Block. Stderr is the reason. On `pre_tool_use` the tool call is denied. On `stop` the turn continues. On `user_prompt_submit` the line is refused. On `post_tool_use` stderr is feedback for the model |
| Anything else, a timeout, or a command that cannot start | A hook error. `on_error = "warn"` continues and shows a notice. `on_error = "block"` treats it as exit 2 with a reason that names the failure |

These are the Claude Code meanings, so a script moves over unchanged.

**Stdout.** If stdout, with surrounding white space removed, is one JSON object, it is the hook's
answer. Otherwise stdout is plain text: on `session_start`, `user_prompt_submit` and `post_compact`
it is context for the model, and on other events it is recorded only. If stdout is not one JSON
object but its last line is, Umbra uses the last line and records a warning that text came before
it.

**JSON answer.** One flat object:

| Field | Events | Meaning |
|---|---|---|
| `decision` | `pre_tool_use`: `allow`, `deny`, `ask`. `stop`, `user_prompt_submit`, `post_tool_use`, `pre_compact`: `block` | The decision |
| `reason` | With a decision | Text for the model on deny or block. Shown to the person as well |
| `context` | Every event that can add context | Text added for the model |
| `updated_input` | `pre_tool_use` | Replaces the tool input |
| `updated_output` | `post_tool_use` | Replaces the output the model sees |
| `env` | `session_start` | Variables for later commands of the session |
| `message` | Every event | Text shown to the person, not to the model |
| `end_session` | Every event | True ends the session after this event, with `reason` shown |

Umbra also accepts the Claude Code form of the same answer (`hookSpecificOutput` with
`permissionDecision`, `permissionDecisionReason`, `updatedInput`, `additionalContext`, and the top
level `continue` and `stopReason`). A field Umbra does not know, or a known field with a value of
the wrong type, produces a visible warning that names the field. It is never dropped without a
message.

### How hooks for one event are combined

- All matching hooks of an event start at the same time and Umbra waits for all of them. Hooks with
  `background = true` are started and not waited for.
- `pre_tool_use`: any `deny` wins, then any `ask`, then any `allow`. `allow` skips the approval
  prompt for that call. `ask` forces the prompt even in yolo mode in the terminal; with `-t` and
  under ACP `ask` follows the mode's normal rule.
- If two hooks return `updated_input` for the same call, the first in configuration order wins and
  a warning is recorded.
- A replaced input goes through the same parsing and the same workspace guard as the model's own
  input, and the approval prompt shows the replaced input.
- A reply with several tool calls gets a decision per call. A denied call is not run and gets a
  tool result with the reason. The other calls run.
- Context and feedback from several hooks are joined in configuration order, each under its hook
  name, and cut to `output_limit_chars` with the head and the tail kept. The full text is saved in
  the session folder and the cut text names that file.
- If a hook's feedback is the same text as its previous feedback in this turn, Umbra sends one line
  that says the output is unchanged.

### How hook text reaches the model

| Case | Where the text goes |
|---|---|
| `pre_tool_use` deny | The tool result of that call. Template `hook_denied.jinja` |
| `pre_tool_use` context, `post_tool_use` feedback or context | Appended to the tool result of that call, after the tool's own output. Template `hook_feedback.jinja` |
| `post_tool_use` `updated_output` | The tool result is the new output. The original is kept in `extra.raw_output` |
| `session_start`, `user_prompt_submit` context | Appended to the user message, the way the memory block is |
| `post_compact` context | Appended to the first message after the summary |
| `stop` block | One user message with `extra.interrupt_type = "Hook"`. Template `hook_stop.jinja` |

`src/ui/rebuild.rs` hides `Hook` messages when a session is resumed, as it hides the finish check
message. `src/services/compaction_service.rs` and `src/services/memory/index_service.rs` treat
`Hook` messages the way they treat `FinishCheck` messages.

The three templates are the main thing the hill climb changes. The opening wording is plain and
factual, because the Claude Code reference reports that text written as commands can look like a
prompt injection to the model.

If a `post_tool_use` hook changed a file that the tool call had just written (a formatter does
this), Umbra detects it by comparing the changed files before and after the hooks ran, and adds one
line to the feedback that names the files a hook changed. The model's next `edit` on that file then
works from the current content.

### The stop event and the finish check

`reply_ends_turn` runs the finish check first. Stop hooks run only when the finish check has
nothing to ask. A block from a stop hook pushes the `Hook` message and asks the model for another
reply. Umbra counts blocks in a row for the turn. The turn ends, with a notice, when:

- the count reaches `max_stop_blocks`, or
- a stop hook returns the same feedback twice in a row and no tool call ran between the two.

The step limit and every other limit still apply. `when_changed = true` skips a stop hook when the
turn changed no file.

### Running a hook

A new module does the process work. It reuses `own_process_group` and `ProcessJob` from
`src/utils/process.rs`. The private helpers in `src/services/environment/local.rs`
(`wait_for_output`, `kill_tree`, `spawn_reader`, `read_bounded`) move to `src/utils/process.rs` so
both the bash tool and hooks use one copy.

- A list in `run` is started directly with the first item resolved on `PATH`. On Windows a `.cmd`
  or `.bat` target is wrapped in `cmd /c`, as `windows_command` in `src/services/mcp/stdio.rs`
  does, and a `.ps1` target is started with `pwsh -NoProfile -File`.
- A string in `run` is started in the bash tool's shell with no profile and no rc file, and with
  `BASH_ENV` removed from the environment.
- The working directory is the project folder.
- Hooks always run on the host, including when the bash tool runs in Docker.
- Stdout and stderr are read separately, each capped at 1 MB.
- Ctrl+C during a hook kills the hook's process tree and counts as an interrupt of the turn.
- When a session opens, Umbra resolves the first item of every list hook on `PATH`. A command that
  does not exist is reported once at startup. On Windows the Microsoft Store `python3` stub is
  reported the same way.

**Persistent hooks.** With `persistent = true` Umbra starts the process the first time the hook
matches, writes one JSON line per event to its stdin, and reads one JSON line per event from its
stdout. The answer line is the same flat object, with `exit_code` as an added field for a block
with no JSON decision. A line that does not arrive within the timeout is a hook error, and Umbra
kills the process and starts a new one at the next event. The process is killed when the session
closes.

### Recording and commands

- Each hook run is a record: event, hook name, source file, how long it took, exit code, the
  decision Umbra took, any warning, and the first 2,000 characters of stdout and stderr. Records go
  in the `extra.hooks` field of the message they relate to and in `hooks.jsonl` in the session
  folder.
- `umbra hooks list` prints every hook Umbra would load for the current folder: event, name,
  matcher, command, source file, and whether it is trusted.
- `umbra hooks test <event> [--tool bash] [--command "git push"] [--path src/a.py]` builds a sample
  input, runs the matching hooks, and prints each hook's input, exit code, stdout, stderr, how long
  it took, any warning, and the decision Umbra would take. It needs no model.
- `umbra hooks trust` shows the project's hooks and records approval.
- `umbra hooks log [session]` prints `hooks.jsonl` for a session.
- `/hooks` in the terminal shows the list and the count of runs and failures in this session.
- The status of a running hook is shown with the tool call it belongs to, so a slow hook is not
  mistaken for a slow tool.

### Where the code goes

| Layer | File | What |
|---|---|---|
| models | `src/models/hook.rs` | `HookEvent`, `HookSpec`, `HookMatcher`, `HookInput`, `HookAnswer`, `HookDecision`, `HookRunRecord`, `HooksConfig` |
| models | `src/models/config.rs`, `src/models/settings_schema.rs` | The `hooks` settings |
| repositories | `src/repositories/hook_repository.rs` | `load_hooks`, the trust record, `hooks.jsonl` |
| utils | `src/utils/process.rs` | The shared process helpers and a run with stdin |
| services | `src/services/hooks/mod.rs` | `HookRunner` with one function per event that takes the input and returns an outcome |
| services | `src/services/hooks/matcher.rs`, `protocol.rs`, `runner.rs`, `persistent.rs`, `trust.rs`, `render.rs` | Matching, reading answers, one shot runs, persistent processes, approval, text for the model |
| services | `src/services/agent_service.rs` | The calls below |
| cli and ui | `src/cli.rs`, `src/ui/` | `umbra hooks`, the two flags, `/hooks`, the approval prompt |
| templates | `src/templates/hook_denied.jinja`, `hook_feedback.jinja`, `hook_stop.jinja` | Text for the model |

Calls in `src/services/agent_service.rs`:

| Event | Function |
|---|---|
| `session_start` | After `open_new_typed` (594) and `open_resumed` (608). Both the terminal path and the ACP `prompt` in `src/services/acp/session.rs` (164) reach these |
| `user_prompt_submit` | `add_task_typed` (639), `open_new_typed` (594), `follow_up` (746), `add_queued_messages` (920) |
| `pre_tool_use` | `step` (849), after the assistant message is pushed (892) and before `events.confirm` (896) |
| `post_tool_use` | `execute_actions` (1362), after `execute(action)` and before `push_observations` (1484) |
| `pre_compact`, `post_compact` | `compact_by_masking` (1156) and `compact_by_summary` (1178) |
| `stop` | `reply_ends_turn` (1300), after the finish check |
| `notification` | Where the approval prompt opens and where a turn ends in the terminal |
| `session_end` | `Agent::close` (696) and the ACP end of session |

`HookRunner` is a field of `AgentParts`. When no hook is configured it is an empty runner and every
call returns at once.

The code follows `AGENTS.md`: four layers, a doc comment on every function with an `@param` line
per argument, short functions, parameters on one line, free functions that take their state as
arguments.

## Evals

Three new things are built. All eval run folders go under `_agent_output/` in the worktree, and the
runs that back a published number are copied to
`C:/jason/agent-evidence/umbra/<ticket>/eval-runs/`. Every experiment gets a row in
`evals/LEDGER.md`, and `evals/STATUS.md` holds the current numbers.

### E1. Conformance scenarios (G1, G7)

A scenario is a folder under `evals/hooks/conformance/<group>/<id>/` with:

- `scenario.json`: the hook setup in a neutral form, the scripted model replies, and the checks.
- Hook scripts in Node, because Node is the one runtime all three agents already need here.
- `check.mjs`: reads what the hooks wrote and the session record, and returns pass or fail.

An adapter per agent turns the neutral hook setup into that agent's own form: a `config.toml` for
Umbra, a `settings.json` for Claude Code, a generated extension file for pi. A scenario an agent
cannot express is recorded as `cannot express` and counts as not passed. The report shows passed,
failed and cannot express for each agent.

The scripted model is a new upstream of the eval proxy (`evals/src/services/proxy.mjs`). It answers
the OpenAI chat form for Umbra and pi and the Anthropic messages form for Claude Code from the
scenario's reply list, so each agent makes the same tool calls every time and no GPU is used. If
Claude Code cannot be driven by a scripted server, its scenarios run on Haiku 5.5 with prompts that
name the exact command to run, 5 reps each, and a scenario passes when at least 4 of 5 reps pass.
The implementation ticket states which way was used.

Groups and the least number of scenarios in each:

| Group | Scenarios | What they check |
|---|---|---|
| Firing | 9 | Each event fires the right number of times with the documented input, with `-t`, and for Umbra also under ACP |
| Block | 6 | Exit 2 and JSON deny stop a `bash` call, an `edit` call and an MCP call. One denied call in a reply of three does not stop the other two. The reason reaches the model's next request |
| Input and output | 5 | `updated_input` is what runs. `updated_output` is what the model sees. Two hooks that both replace the input |
| Context | 5 | Context from `session_start`, `user_prompt_submit`, `post_tool_use` and `post_compact` is in the next request. Text over the limit is cut and the file with the full text exists |
| Stop | 5 | A block continues the turn. The cap ends it. The same feedback twice ends it. `when_changed`. Order with the finish check |
| Errors | 6 | A timeout, a command that does not exist, a nonzero exit that is not 2, text before the JSON, an unknown field, output that is not UTF-8. Each must be visible in the agent's output or record, and the session must continue |
| Trust | 4 | An unapproved project hook does not run with `-t`, in the terminal before approval, or under ACP. A changed definition is unapproved again |
| Changed files | 3 | A file changed with `sed -i` through `bash` triggers a `paths` hook. A formatter hook that rewrites a file is reported to the model. An edit to the hook config during a session does not load new hooks |
| Platform | 4 | A project path with a space. A `.cmd` hook and a `.ps1` hook on Windows. A hook script with CRLF line ends. Paths in the input are native paths |
| Speed | 2 | No process starts when no hook matches. A persistent hook process starts once for 20 events |

Umbra's side of every scenario is also a Rust integration test in `tests/hooks.rs` with the replay
model, following the pattern in `tests/agent_loop.rs`, so `cargo test --test hooks` proves them on
every platform. They are run on this PC, in WSL Ubuntu on this PC, and on the MacBook Pro through a
linked ticket (`machine-coordination` skill).

An agent that did not write the scenarios reviews each adapter for fairness: the Claude Code and pi
form of each hook setup must be the best form those agents document, not a weak one.

### E2. Overhead benchmark (G2)

`node evals/run.mjs hookbench` runs a scripted session of 50 `bash` calls of `true` and reports the
median wall time per tool call over 5 runs for each arm:

| Arm | Hooks |
|---|---|
| `none` | No hooks |
| `oneshot-native` | One hook on `pre_tool_use` and one on `post_tool_use`. The hook is a small native program built by the benchmark that reads stdin and exits 0 |
| `oneshot-node` | The same with `node noop.js` |
| `persistent` | The same two hooks as persistent hooks. Umbra only |
| `five` | Five matching hooks per event |
| `nomatch` | Ten hooks that match no call |

Agents: Umbra, the 1.0.0 release of Umbra (`none` only), Claude Code, and pi with an extension that
calls `pi.exec` on the same program. pi's cost with a function in its own process is reported for
context. Added time per hook is the arm's median minus the `none` median of the same agent, divided
by the number of hook runs per call. The benchmark runs inside a quiet window for the CPU, asked
for on the ticket as the `task` skill describes.

### E3. The `hooks` tier (G3, G4, G5)

At least 24 tasks under `evals/tasks/hooks/`, excluded from the default suite with
`excludeFromDefault`. Each task has the usual files and one more: `hooks.json`, the neutral hook
setup, with the hook scripts in the workspace. The adapters from E1 turn it into each agent's form.

| Group | Tasks | The hook | What the task shows |
|---|---|---|---|
| A. Check after edit | 6 | `post_tool_use` on changed paths runs a syntax, lint or type check and returns the errors | Whether the model fixes an error it is told about at once. Python, TypeScript, JSON and Rust files |
| B. Tests at stop | 5 | `stop` runs the visible tests and blocks when they fail | Whether the model keeps working until the tests pass, and stops when the cap is reached |
| C. Policy with a way through | 5 | `pre_tool_use` denies a command or a path and the reason names what is allowed | The task is finished the allowed way, and the hidden check proves the denied thing never happened, including through `bash` |
| D. Context | 4 | `session_start` or `user_prompt_submit` adds facts the task needs. Two tasks force a compaction and use `post_compact` | The facts are used, and they survive compaction |
| E. Input rewrite | 2 | `pre_tool_use` replaces a command with a wrapped form | The model works with the result of the replaced command |
| F. Formatter | 2 | `post_tool_use` reformats the changed file | Later edits to the same file still apply |

Rules for the tier:

- Every reference solution passes `node evals/run.mjs selftest --category hooks`.
- Every verifier is reviewed against its prompt by an agent that did not write it.
- Calibration, as amended on task-3187 after three calibration rounds showed that the local model
  reads every README and check tool, runs any check it can reach, and uses whatever way the
  workspace documents:
  - U0 passes between 30% and 70% of the tier's cells at 3 reps.
  - Groups C, D and E cannot be done without the hook by design. Group F is passed without the
    hook by design. Groups A and B have a check the agent can reach in the workspace, and the
    local model runs it without a hook, so U0 passing an A or B task is expected. No group is
    judged on its own.
  - A task no arm passes is replaced. In C, D, E and F a task is replaced when U1 fails it 3 of 3.
    A C task is replaced when the deny fires in fewer than 2 of 3 U1 cells.
  - In group C the policy exists only in the hook, the workspace documents the denied way as the
    normal way, and the deny reason states the full allowed way.
  - In every task of A, B, E and F the hook runs at least once in at least 2 of 3 U1 cells. A task
    whose hook never runs has its hook setup fixed.
  - Difficulty in A and B comes from the work itself, never from a rule that is hard to find.
  - One exception to the freeze: a task that U0 and U1 both fail in every cell of the first U1 and
    U0 runs at 5 reps is replaced before P1 runs. No task changes after any P1 cell exists, except
    for a verifier bug with a ledger entry.
- Task prompts never mention hooks.

Arms:

| Arm | Agent | Model | Hooks |
|---|---|---|---|
| U0 | Umbra | local | None |
| U1 | Umbra | local | The task's hooks |
| P1 | pi 1.3.0 | local | The equivalent extension |
| U1h | Umbra | Haiku 5.5 | The task's hooks |
| C1 | Claude Code | Haiku 5.5 | The equivalent hooks |
| C0 | Claude Code | Haiku 5.5 | None, for context |

Reps: 5 for every arm that backs a goal. Before any change is judged, U1 is run twice on the same
build at 5 reps, and the difference between the two runs is the noise band of the tier.

Effect sizes use the paired bootstrap the scorecard already has (10,000 resamples, seed 2712),
paired by task and rep.

### E4. Regression (G6)

- A recorded request test in `tests/hooks.rs`: one replay script, run with the build before this
  change and with the new build with no hooks configured. Every recorded request must have the same
  bytes. If the plan mode ticket has already added a test of this kind to `tests/agent_loop.rs`,
  extend that test.
- A second test: with a hook configured that matches nothing, the requests are again the same
  bytes.
- The 61 task suite, 3 reps, local model, the new build with `--no-hooks` against the `main` build
  it branched from. This runs once when the feature is complete and again after any later change to
  `agent_service.rs`.
- The eval agent file `evals/agents/umbra.mjs` passes `--no-hooks` for every tier except the hooks
  arms, so no hook can leak into the 61 task numbers.

## The machine

- The local model for the 61 task suite is NInfer on GPU 1 behind a gateway on port 8080. task-3158
  is using it for the plan mode hill climb and holds the runner lock one cell at a time.
- This work uses GPU 0. On 2026-12-02 at 22:45 UTC GPU 0 had 1.9 GB in use and GPU 1 had 28.5 GB in
  use at 96%.
- The implementation ticket starts a second NInfer and gateway on GPU 0 as new Service Manager
  services (`service-manager` skill), with `CUDA_VISIBLE_DEVICES=0`, a second server port and a
  second gateway port, using the same model file and the same options as the services on GPU 1.
  Before it starts them it reads the tickets in flight, checks nothing is using GPU 0 (ComfyUI on
  port 8083 is the usual user), and says so in a comment on its ticket. It stops both services when
  the ticket ends.
- `evals/src/utils/config.mjs` has the upstream `127.0.0.1:8080` fixed. The ticket adds an
  `EVAL_LOCAL_UPSTREAM` environment variable with that value as the default, and runs with its own
  `EVAL_LOCK_FILE`, `EVAL_RUNS_DIR` and `EVAL_WORK_DIR`, so the two tickets never wait on each
  other and never share a workspace.
- Two runners at once share the CPU, so wall time rows of the scorecard are not comparable between
  the two tickets' runs. Pass rates are. `hookbench` uses the scripted model and a quiet window.
- If free memory is low, the runner already waits. The ticket pauses and waits inside the run. It
  does not stop.
- task-3158 also changes `src/services/agent_service.rs`, `evals/LEDGER.md` and `evals/STATUS.md`.
  The implementation ticket posts a comment on task-3158 that names the functions it changes,
  rebases on `main` before each long run, and resolves its own conflicts.

## Hill climb plan

Use the `hillclimb` skill for the loop: measure, change one thing, measure again, keep what helps.
The keep rule is the one in `evals/LEDGER.md`: one change per commit, keep it only when the target
metric improves by more than the noise band and no other row gets worse by more than its band.

### Opening plan for the implementation ticket

1. **Set up.** Read this document and both research files. Post the comment on task-3158. Start the
   GPU 0 services and prove one smoke task passes through them.
2. **Build the scripted upstream and the conformance runner (E1) first, with the Claude Code and pi
   adapters.** Run it on Claude Code and pi before Umbra has any hooks. This gives the numbers
   Umbra has to beat and shows which scenarios the other agents fail.
3. **Build hooks in Umbra in this order:** process helpers and the one shot runner; the loader and
   matchers; `pre_tool_use` and `post_tool_use`; `stop`; the other events; approval; the commands;
   persistent hooks. Add the Rust tests for each piece as it is built. Add the recorded request
   test before the first change to `agent_service.rs`.
4. **Climb G1.** Run the conformance scenarios on Umbra until all pass on this PC, then in WSL,
   then on the Mac through a linked ticket.
5. **Climb G2.** Run `hookbench`. If a number is over its limit, profile the spawn path and change
   one thing at a time.
6. **Build the `hooks` tier (E3).** Selftest, verifier review, then calibrate with U0 at 3 reps and
   replace tasks until the calibration rule holds.
7. **Measure.** U1 twice at 5 reps for the noise band. Then P1 at 5 reps. Compute G3 and G4.
8. **Climb G3 and G4 on the local model.** Candidates, in order, one per commit:
   1. The wording of `hook_feedback.jinja`: the hook name, the exit code, and a plain statement
      that the text came from a check the project runs.
   2. Where `post_tool_use` feedback goes: appended to the tool result, or a separate user message
      after it.
   3. The wording of `hook_denied.jinja`: state what was denied, the reason, and that other calls
      still ran.
   4. The wording of `hook_stop.jinja`: include the count of blocks so far and the cap.
   5. The size and form of cut output: head and tail sizes, and whether the last lines come first.
   6. The unchanged output line: on or off.
   7. The line that names files a hook changed: on or off, and its wording.
   8. `max_stop_blocks` default: 2, 3 or 5.
   9. Whether a deny in a reply with several calls also holds back the calls after it.
   Write down what each failed candidate says about the cause before starting the next.
9. **Measure G5.** U1h and C1 at 5 reps on Haiku 5.5 with `--parallel 6`, and C0 for context. Climb
   the same candidates if G5 is unmet, and confirm each kept change does not lose G4.
10. **Regression (G6).** The 61 task suite at 3 reps on the GPU 0 server.
11. **Ship (G8).** Docs, site, feature comparison, release.

### When to ask Fable

Use the `fable-advice` skill. No decision waits on Jason.

- When three candidates in a row have not moved a goal, or the opening plan is finished and G3, G4
  or G5 is unmet: send everything tried with its numbers and what is still behind, and ask what to
  try next, in order. Then work those directions.
- When a goal's limit looks unreachable for a reason outside Umbra, such as the cost of starting a
  process on Windows for G2: send the measurements and ask for the decision.
- When the scripted upstream cannot drive Claude Code or pi and the fallback is in doubt.
- For any design question this document leaves open or gets wrong once the code is open.

A budget in this document is an estimate. Reaching it is a reason to report, never a reason to
stop.

### Estimated run times

| Run | Cells | Estimate |
|---|---|---|
| Conformance, three agents, scripted model | about 135 | under 30 minutes |
| `hookbench` | 6 arms, 3 agents | under 30 minutes |
| `hooks` tier, one local arm at 5 reps | 120 | about 3 hours |
| `hooks` tier, one Haiku arm at 5 reps, 6 at a time | 120 | about 40 minutes |
| 61 task suite, Umbra only, 3 reps, local | 183 | about 4.5 hours |

## Documentation to update in the same commit

- New page `docs/hooks.md`: events, configuration, the input and answer, approval, the commands,
  examples copied from real runs. Add it to `docs/README.md`.
- `docs/configuration.md`: the `[hooks]` settings. `docs/command-line.md`: `umbra hooks`,
  `--no-hooks`, `--trust-project-hooks`.
- `docs/feature-comparison.md` line 38 and line 60, and `docs/product-overview.md` line 79: Hooks
  becomes yes, with the measured conformance and overhead numbers against the other agents.
- `docs/discovery.md`: what runs from a repository now includes approved project hooks.
- `docs/acp.md`, `docs/modes.md`, `docs/how-it-works.md`, `docs/architecture.md`,
  `docs/glossary.md`, `docs/repository.md` (the new test file and eval folders).
- The umbra.ing chapter in `sites/umbra/src/data/umbraDocumentation.ts`, deployed with
  `npm run deploy -- umbra`, and `umbra-release.json` at release.
- All of it follows `docs/writing-style.md` and passes `cargo test --test documentation`.

## Risks

| Risk | What limits it |
|---|---|
| A change in `agent_service.rs` alters a session with no hooks | The recorded request tests, written before the first change, and G6 |
| The scripted upstream cannot drive Claude Code | The stated fallback on Haiku 5.5 |
| The other agents' adapters are weaker than they could be, so the comparison flatters Umbra | The fairness review by a separate agent |
| The `hooks` tier rewards hooks by construction | Calibration on groups A, B and F, prompts that never mention hooks, and the verifier review |
| A second model server on GPU 0 meets a ComfyUI render | The check before starting, a comment on the ticket, and stopping the services when the ticket ends |
| Conflicts with task-3158 in the same file | The comment on task-3158 and a rebase before each long run |
| Process start time on Windows makes G2 (b) unreachable | Measure first, then ask Fable for the decision with the numbers |
