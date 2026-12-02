# Hooks in other coding agents: web research for the Umbra hooks design

Research date: 2026-12-02. Every claim carries the URL of the page it came from. A claim marked **unconfirmed** came from memory or from a search result snippet and was not read on a page today.

How to read the sources. The product documentation pages were fetched and read through a summarizer that returned text from the page. For very long pages (the Claude Code hooks reference is about 300,000 characters) the whole page was read in three chunks. Pages on `claudeissues.com` could not be fetched, so those reports are cited from search result text only and are marked as such. GitHub issue pages on `github.com` were read directly where noted.

Contents

1. Claude Code
2. pi
3. OpenAI Codex CLI
4. opencode
5. Gemini CLI
6. Cursor (and the Grok Build page it now redirects to)
7. Cline
8. GitHub Copilot (CLI, VS Code, cloud agent)
9. Amp, Goose, Kiro, Crush, Qwen Code, Roo, Aider
10. Reported problems
11. Use cases and measured evidence
12. Comparison matrix
13. Facts that could not be confirmed

---

## 1. Claude Code

Sources: reference https://code.claude.com/docs/en/hooks and guide https://code.claude.com/docs/en/hooks-guide (both read in full on 2026-12-02).

### 1.1 Feature table

| Item | Value |
|---|---|
| Events | 34 events, listed in 1.2 |
| Can block | Yes, on many events. `PreToolUse`, `UserPromptSubmit`, `UserPromptExpansion`, `PreSkillShellCommand`, `Stop`, `SubagentStop`, `TeammateIdle`, `TaskCreated`, `TaskCompleted`, `ConfigChange` (not `policy_settings`), `PostToolBatch`, `PreCompact`, `PreModelSwitch`, `Elicitation`, `ElicitationResult`, `WorktreeCreate`, `WorktreeRemove` |
| Can modify tool input | Yes. `PreToolUse` returns `hookSpecificOutput.updatedInput`, which replaces the whole input object. `PermissionRequest` allow can also return `updatedInput`, which is re checked against deny and ask rules |
| Can modify tool output | Yes, `PostToolUse` returns `hookSpecificOutput.updatedToolOutput` (replaces what the model sees; the shape must match the tool's output or it is ignored for built in tools). The original output is still captured by telemetry |
| Can inject context | Yes. `additionalContext` on `PreToolUse`, `PostToolUse`, `SessionStart`, `UserPromptSubmit`, `Stop`, `SubagentStop`. Plain stdout on `UserPromptSubmit`, `UserPromptExpansion`, `SessionStart`, `PostModelSwitch` becomes context |
| Config format | JSON. Structure is event, then matcher group, then a list of handlers |
| Hook types | `command`, `http`, `mcp_tool`, `prompt`, `agent` (experimental) |
| Timeout default | 600 s for `command`, `http`, `mcp_tool`. 30 s for `prompt`. 60 s for `agent` (30 s on `UserPromptSubmit`). 30 s for `UserPromptSubmit`, `PreModelSwitch`, `PostModelSwitch` command hooks. 10 s for `MessageDisplay`. `SessionEnd` hooks share a 1.5 s budget, raised to match a longer per hook timeout up to 60 s |
| Runs in parallel | Yes. All matching hooks run in parallel. More than 12 prompt or agent hooks run 12 at a time. Identical handlers in several settings files run once |
| Windows notes | Shell form uses Git Bash when installed, otherwise PowerShell. `"shell": "powershell"` forces PowerShell. Exec form (`args` present) needs a real `.exe`. Without Git Bash, a shell form `PreToolUse`, `PermissionRequest` or `PreSkillShellCommand` hook that fails blocks the action unless `onFailure` is set. `CLAUDE_CODE_GIT_BASH_PATH` points at Git Bash |

### 1.2 Every event (from the reference)

Source: https://code.claude.com/docs/en/hooks and the table at https://code.claude.com/docs/en/hooks-guide

| Event | When it fires |
|---|---|
| `SessionStart` | Session begins or resumes |
| `Setup` | `--init-only`, or `--init` or `--maintenance` with `-p` |
| `UserPromptSubmit` | Prompt submitted, before processing. Also on turns Claude Code starts itself |
| `UserPromptExpansion` | A typed command expands into a prompt. Can block |
| `PreSkillShellCommand` | Before a skill's injected shell command runs. Can block |
| `PreToolUse` | Before a tool call. Can block |
| `PermissionRequest` | A tool call needs a permission decision |
| `PermissionDenied` | Auto mode denies a tool call |
| `PostToolUse` | After a tool call succeeds |
| `PostToolUseFailure` | After a tool call fails |
| `PostToolBatch` | After a parallel batch of tool calls resolves, before the next model call |
| `Notification` | Claude Code sends a notification |
| `MessageDisplay` | While assistant text is displayed (display only) |
| `SubagentStart` | Subagent spawned |
| `SubagentStop` | Subagent finished |
| `TaskCreated` | A task is created through `TaskCreate` |
| `TaskCompleted` | A task is marked completed |
| `Stop` | Claude finishes responding. Does not fire on user interrupts |
| `StopFailure` | The turn ends on an API error |
| `TeammateIdle` | An agent team teammate is about to go idle |
| `InstructionsLoaded` | A CLAUDE.md or `.claude/rules/*.md` file is loaded (session start and lazy loads) |
| `ConfigChange` | A configuration file changes during the session |
| `CwdChanged` | Working directory changes |
| `DirectoryAdded` | A directory is added with `/add-dir` or the SDK |
| `FileChanged` | A watched file changes on disk. `matcher` lists filenames |
| `WorktreeCreate` | A worktree is created. Replaces the default git behavior |
| `WorktreeRemove` | A worktree that a `WorktreeCreate` hook created is removed |
| `PreCompact` | Before context compaction |
| `PostCompact` | After context compaction |
| `PreModelSwitch` | Before a requested model switch. Can block |
| `PostModelSwitch` | After the model changes |
| `Elicitation` | An MCP server asks for user input |
| `ElicitationResult` | After the user responds to an MCP elicitation |
| `SessionEnd` | Session terminates |

Cadence: per session (`SessionStart`, `SessionEnd`), per turn (`UserPromptSubmit`, `Stop`, `StopFailure`) and per tool call (`PreToolUse`, `PostToolUse`). Source: reference page.

### 1.3 Input on stdin

Common fields: `session_id`, `prompt_id`, `transcript_path`, `cwd`, `scratchpad_dir`, `permission_mode` (`default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`), `effort`, `hook_event_name`. `agent_id` and `agent_type` appear inside subagents. `model` appears only on `SessionStart`. Source: reference page.

Per event fields (reference page):

- `PreToolUse`: `tool_name`, `tool_input`, `tool_use_id`. MCP tools add `mcp_server` with `name` and `source`.
- `PostToolUse`: `tool_name`, `tool_input`, `tool_response`, `tool_use_id`, optional `duration_ms`.
- `PostToolUseFailure`: `tool_name`, `tool_input`, `tool_use_id`, `error`, optional `is_interrupt`, `duration_ms`.
- `PermissionRequest`: `tool_name`, `tool_input`, optional `permission_suggestions`.
- `PermissionDenied`: `tool_name`, `tool_input`, `tool_use_id`, `reason`.
- `PostToolBatch`: `tool_calls`, each with `tool_name`, `tool_input`, `tool_use_id`, `tool_response`.
- `SessionStart`: `source` (`startup`, `resume`, `clear`, `compact`, `fork`), optional `model`, `agent_type`, `session_title`. On resume or fork it adds cache information such as `prompt_cache_likely_expired`.
- `UserPromptSubmit`: `prompt`.
- `Stop` and `SubagentStop`: `stop_hook_active`, `last_assistant_message`. The guide says to use `last_assistant_message` because `transcript_path` may not yet contain the final message.

### 1.4 Output protocol

Source: reference page, sections on exit codes and JSON output.

- Exit 0: success. Stdout is parsed as JSON only if it is exactly one JSON object. Otherwise it is plain text.
- Exit 2: blocking error. Stderr is the reason. The effect depends on the event. On `PostToolUse` and `PostToolUseFailure` stderr goes to Claude but the tool has already run.
- Any other exit code: does not block. A `<hook name> hook error` notice appears. `onFailure: "block"` (v2.1.295 and later) turns failures, timeouts and invalid output into blocks.
- Exit 2 on `PermissionRequest` is ignored. Use JSON `hookSpecificOutput.decision`.
- Exit 2 with JSON: `continue: false` takes precedence on `Stop`. On `PreToolUse` the call stays blocked even if the JSON says allow.
- Universal JSON fields: `continue` (default true), `stopReason`, `suppressOutput` (the reference says it has no effect), `systemMessage` (warning shown to the user), `terminalSequence` (OSC or BEL sequences, interactive only).
- Top level `decision: "block"` with `reason` is used on `UserPromptSubmit`, `UserPromptExpansion`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `ConfigChange`, `PreCompact`.
- `PreToolUse` uses `hookSpecificOutput.permissionDecision` with values `allow`, `deny`, `ask`, `defer` (`defer` needs `-p` mode), plus `permissionDecisionReason`, `updatedInput`, `additionalContext`. The top level `decision` and `reason` fields are deprecated for this event. Multiple hooks combine as `deny`, then `defer`, then `ask`, then `allow`.
- `PermissionRequest` returns `hookSpecificOutput.decision` with `behavior` (`allow` or `deny`), `updatedInput`, `updatedPermissions`, `message`, `interrupt`.
- `PostToolUse` returns `decision`, `reason`, `additionalContext`, `classifierContext`, `updatedToolOutput`, `updatedMCPToolOutput`.
- `SessionStart` returns `additionalContext`, `initialUserMessage`, `sessionTitle`, `watchPaths`, `reloadSkills`.
- `UserPromptSubmit` cannot rewrite the prompt. It can block, add `additionalContext`, set `sessionTitle`, or set `suppressOriginalPrompt`.
- `additionalContext` is wrapped as a system reminder. It is capped at 10,000 characters per string. Over the cap, the model gets a file path and a 2,000 character preview. The reference advises factual phrasing because imperative "system" phrasing can trigger prompt injection defenses.
- `additionalContext`, `systemMessage`, `initialUserMessage` and plain stdout are each capped at 10,000 characters and no setting raises the cap.

Prompt and agent hook response (guide, "Prompt-based hooks" and "Agent-based hooks"): `{"ok": true|false, "reason": "...", "impossible": true|false}`. `impossible` is honored only on `Stop` and `SubagentStop`. Agent hooks run a subagent with Read, Grep, Glob for up to 50 turns. HTTP hooks POST the same JSON and read the same output schema from the response body (reference page).

### 1.5 Matchers and the `if` field

Source: reference page.

- `"*"`, empty or omitted matches all. A value of only letters, digits, `_`, `-`, space, `,` or `|` is an exact match or a list. Anything else is a JavaScript regex, unanchored.
- Matched field: tool name for tool events, `source` for `SessionStart`, trigger for `PreCompact`, agent type for subagent events, and so on. `UserPromptSubmit`, `Stop` and several others have no matcher and always fire. A matcher on an event without matcher support is silently ignored.
- MCP tools are named `mcp__<server>__<tool>`. A bare `mcp__memory` matches nothing.
- The `if` field takes one permission rule such as `Bash(git *)` or `Edit(*.ts)`. It is evaluated only on tool events. On other events a hook with `if` set does not run. The reference calls the filter best effort and says to use permissions for hard enforcement.

### 1.6 Config locations and precedence

Source: reference page.

| Location | Scope |
|---|---|
| `~/.claude/settings.json` | All projects |
| `.claude/settings.json` | One project, committed |
| `.claude/settings.local.json` | One project, gitignored |
| Managed policy settings | Organization |
| Plugin `hooks/hooks.json` | While the plugin is enabled |
| Skill frontmatter | While the skill is active |
| Subagent frontmatter | While the subagent runs. A `Stop` hook there becomes `SubagentStop` |

Hook entries merge across levels and nothing is replaced. Managed hooks cannot be disabled from outside managed settings. `disableAllHooks: true` turns hooks off. `allowManagedHooksOnly` blocks user, project, local and plugin hooks. `allowedHttpHookUrls` limits HTTP hook targets. Settings, managed and plugin hooks also run inside subagents.

### 1.7 Environment variables and working directory

`CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA`, `CLAUDE_PLUGIN_OPTION_<KEY>`, `CLAUDE_CODE_REMOTE`, `CLAUDE_EFFORT`. `CLAUDE_ENV_FILE` is set for `SessionStart`, `Setup`, `CwdChanged` and `FileChanged` hooks only. Hooks append `export` lines to it, and the lines run before each Bash command. PowerShell receives the variables only if every line is a plain assignment. Hooks inherit the environment but `OTEL_*` exporter variables are stripped. In worktrees `${CLAUDE_PROJECT_DIR}` stays at the main project root while the input `cwd` follows the worktree. Source: reference page.

### 1.8 Async hooks and the Stop loop guard

Source: reference page and https://code.claude.com/docs/en/hooks-guide.

- `async: true` runs a command hook in the background. It cannot return decisions. The timeout is not enforced. `asyncRewake: true` wakes Claude when the hook exits with code 2. In `-p` mode, unfinished async hooks are killed at teardown.
- `stop_hook_active` is true when Claude is already continuing because of a Stop hook. Claude Code ends the turn with a warning after 8 consecutive Stop hook blocks with no tool call in between. `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` raises the cap.

### 1.9 Security model

Source: reference page, "Security considerations", and https://code.claude.com/docs/en/hooks-guide.

- Command hooks run with the user's full permissions.
- Interactive sessions hold back hooks from every settings file, including `~/.claude/settings.json`, until the user accepts the trust dialog for the folder or a parent. `-p` and SDK sessions never show the dialog and treat the folder as trusted, so a repository's `.claude/settings.json` hooks run there. The reference suggests `--bare` or `--settings '{"disableAllHooks": true}'` before scripting `claude -p` over unfamiliar code.
- `/hooks` is a read only browser of configured hooks. The hooks guide says file edits are normally picked up automatically and a restart is needed only when the watcher misses a change. The older claim that hooks are snapshotted at startup is **unconfirmed** today; the current pages describe live reload.
- A hook's `deny` holds in every permission mode, including `bypassPermissions`. A hook's `allow` does not override deny rules from settings.
- Debugging: `claude --debug-file <path>`, `/debug` mid session, and `Ctrl+O` for the transcript view. Since v2.1.296 each command hook logs a line such as `finished with status 0 (31ms)`. Debug log strings to search for: `Hook output does not start with {` and `Hook JSON output had unrecognized keys`.

### 1.10 Documented limitations (from the docs themselves)

Source: guide "Limitations" section.

- Command hooks cannot trigger slash commands or tool calls.
- `Stop` hooks do not fire on user interrupts. API errors fire `StopFailure`.
- When several `PreToolUse` hooks return `updatedInput` for the same tool, Claude Code does not merge them and does not say which one wins.
- Every matching hook runs to completion even if a sibling returns `deny`.

---

## 2. pi (badlogic/pi-mono)

Sources: extensions reference https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/extensions.md (first 100,000 of 159,146 characters read), README https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/README.md, release notes https://pi.dev/changelog/releases/0.35.0 (via search result only).

Pi has no shell hooks. Version 0.35.0 merged hooks and custom tools into one "extensions" system (https://pi.dev/changelog/releases/0.35.0, seen in a search result, page not opened). An extension is a TypeScript module whose default export receives an `ExtensionAPI` and subscribes with `pi.on(event, handler)`. The README says pi "skips features like sub-agents and plan mode" and that extensions, skills, prompt templates and themes are how users adapt it.

### 2.1 Feature table

| Item | Value |
|---|---|
| Events | About 40. Listed in 2.2 |
| Can block | Yes. `tool_call` returns `{block: true, reason?, terminate?}`. `input` can return `{action: "handled"}`. Session events return `{cancel: true}`. `user_bash` can return a result without running anything |
| Can modify tool input | Yes. `tool_call.input` is mutable in place. Mutations take effect with no re validation, and later handlers see them |
| Can modify tool output | Yes. `tool_result` is a chained handler that returns partial patches to `content`, `details`, `structuredContent`, `isError`. `message_end` can replace a message |
| Can inject context | Yes. `before_agent_start` returns `{message?, systemPrompt?}` and can mutate `systemPromptOptions`. `context` and `context_with_system` return a replacement message list. `sendMessage`, `sendUserMessage`, `appendEntry` |
| Config format | TypeScript or JavaScript files loaded with jiti, no build step |
| Hook types | One: in process function. No command, HTTP or prompt type. `pi.exec(cmd, args, opts)` runs a process without a shell |
| Timeout default | No general handler timeout is stated in the part of the page read. `pi.exec` takes a `timeout`, and a process that ignores SIGTERM gets SIGKILL after 5 seconds |
| Runs in parallel | Handlers run in order: extension load order, then registration order. Tool calls themselves run in parallel by default |
| Windows notes | None found on the page |

### 2.2 Events (from the extensions reference)

- Startup and resources: `project_trust`, `resources_discover`, `mcp_servers_change`.
- Session: `session_start`, `session_info_changed`, `session_before_switch`, `session_before_fork`, `session_before_compact`, `session_compact`, `session_compact_failed`, `session_before_tree`, `session_tree`, `session_shutdown`.
- Agent: `before_agent_start`, `agent_start`, `agent_end`, `agent_before_settle`, `agent_settled`, `ui_prompt_start`, `ui_prompt_end`.
- Turn: `turn_start`, `turn_end`.
- Provider and messages: `context`, `context_with_system`, `before_provider_headers`, `before_provider_request`, `after_provider_response`, `provider_stream_event`, `cache_warming_decision`, `message_start`, `message_update`, `message_end`.
- Tools: `tool_execution_start`, `tool_execution_update`, `tool_execution_end`, `tool_call`, `tool_result`. Every tool event carries `parentToolCallId` when another tool made the call.
- Input and bash: `user_bash`, `input`.
- Model: `model_select`, `thinking_level_select`.

Order for a tool call: `tool_execution_start`, `tool_call`, `tool_execution_update`, `tool_result`, `tool_execution_end`. Unknown tools and invalid arguments skip `tool_call`. A blocked call skips execution and `tool_result` but still gets `tool_execution_end` with an error result.

### 2.3 What pi can do that shell hooks cannot

All from the extensions reference page.

1. Run in the agent process with shared state. A handler can read the session tree (`ctx.sessionManager`), the model registry, context usage (`ctx.getContextUsage()`), and the active system prompt.
2. Rewrite the whole model request. `context` and `context_with_system` replace the message list before every model call. `before_provider_request` replaces the provider payload. `before_provider_headers` edits headers.
3. Edit the system prompt and the tool list for one run through `before_agent_start` and `systemPromptOptions.selectedTools`.
4. Replace compaction. `session_before_compact` can return its own `{summary, firstKeptEntryId, tokensBefore}` and skip the built in summary.
5. Decide whether the agent continues at the end of a run. `agent_before_settle` and `turn_end` return `{continue: true}` or extra session entries. This is the in process version of a Stop hook, with a note in the reference to guard against endless loops.
6. Register new tools that the model can call (`registerTool`), new commands, shortcuts, flags, providers, virtual models and MCP servers while the session runs.
7. Show interactive UI from a hook: `ctx.ui.select`, `confirm`, `input`, `editor`, widgets and status lines. A shell hook can only print text.
8. Replace the bash backend. `user_bash` can return `{operations}` to run the user's `!` commands somewhere else, or return a result without running.
9. Transform user input before skill expansion (`input` handler with `{action: "transform"}`).
10. Persist hook state outside the model context with `appendEntry`, and keep it with the session.
11. Send messages as the user, as a steer or as a follow up (`sendUserMessage`, `sendMessage` with `deliverAs`).
12. Typed events with narrowing helpers such as `isToolCallEventType`.

### 2.4 Loading and trust

- Auto discovered: `~/.pi/agent/extensions/*.ts|js` and `*/index.ts|js`, plus `.pi/extensions/` in the project. Also `settings.json` entries `packages` (`npm:` or `git:`) and `extensions` paths. `pi -e ./path.ts` for a quick test. `/reload` hot reloads auto discovered extensions only.
- Extensions run with the user's full OS permissions. Project local extensions load only after the project is trusted. A `project_trust` event lets an extension answer the trust question. `defaultProjectTrust` and `trust.json` control the default.
- The reference says safety gates should fail closed. A handler error at a turn boundary is reported and later handlers still run.

### 2.5 Weaknesses relative to shell hooks

- Extensions are TypeScript. A user who writes shell, Python or Go has to wrap the work in `pi.exec`.
- Only one language and one runtime, so no HTTP or LLM prompt hook types.
- No isolation. A bad extension can read credentials and history (stated on the page).

---

## 3. OpenAI Codex CLI

Source: https://developers.openai.com/codex/hooks, which redirects to https://learn.chatgpt.com/docs/hooks (read in full). Config page https://github.com/openai/codex/blob/main/docs/config.md has only a one paragraph "Lifecycle hooks" section and the `allow_managed_hooks_only` key.

### 3.1 Feature table

| Item | Value |
|---|---|
| Events | `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `SubagentStop`, `Stop`, `PreModelRequest`, `PostModelRequest`, `Interrupt`, `SessionStart`, `SubagentStart`, `SessionEnd` |
| Can block | Yes. `PreToolUse`, `PermissionRequest`, `PostToolUse` (replaces the result with feedback), `UserPromptSubmit`, `Stop` (creates a continuation prompt), `SubagentStop`, `PreCompact` (`continue: false`) |
| Can modify tool input | Yes. `PreToolUse` with `permissionDecision: "allow"` and `updatedInput`. For Bash and `apply_patch` it must contain a string `command`. For MCP tools it replaces the arguments object |
| Can modify tool output | No. `updatedMCPToolOutput` on `PostToolUse` is unsupported and fails the hook. A block replaces the result with the hook's feedback |
| Can inject context | Yes. `additionalContext`. Plain stdout is developer context on `SessionStart`, `UserPromptSubmit`, `SubagentStart`. Default limit about 2,500 tokens per message, with `additionalContextLimit` per handler. Oversized output is written to `<temp_dir>/hook_outputs/<session_id>/<uuid>.txt` and the model gets a head and tail preview |
| Config format | `hooks.json` or inline `[hooks]` in `config.toml`. Event, then matcher group, then handlers |
| Hook types | `command` and `mcp_tool` run. `prompt` and `agent` are parsed but skipped |
| Timeout default | 600 s. `SessionEnd` and `Interrupt` default to 1 s, maximum 3 s |
| Runs in parallel | Yes. Matching command hooks for one event launch concurrently. Same command registered in two files runs twice |
| Windows notes | `commandWindows` overrides `command` on Windows. System path `%ProgramData%\OpenAI\Codex\hooks.json`. User path `%USERPROFILE%\.codex\hooks.json`. No other Windows behavior described |

### 3.2 Details

- Locations: system `/etc/codex/hooks.json`, user `$CODEX_HOME/hooks.json`, trusted project `.codex/hooks.json`, inline `[hooks]`, plugin `hooks/hooks.json`, managed `requirements.toml` with `managed_dir`. `[features] hooks = false` disables hooks.
- Matchers: regex on tool name. For `apply_patch` the matcher can be `Edit` or `Write` but the input still says `apply_patch`. `UserPromptSubmit`, `Stop`, `Interrupt` and model request hooks ignore matchers.
- Input fields: common `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`, `turn_id`. `Stop` and `SubagentStop` include `stop_hook_active` and `last_assistant_message`. `PostModelRequest` includes `status`, `error`, `token_usage`.
- Exit 2 blocks on `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `SubagentStop`. Other exit codes are not specified and are reported as hook failures.
- Model request hooks are diagnostic only. They cannot change context or block requests.
- `async: true` runs a command in the background. At most 8 background hooks per session. Background hooks cannot block, approve or rewrite anything.
- Trust: non standard hooks must be reviewed with `/hooks`. Trust is tied to the hook's hash, so a changed hook is skipped until reviewed. Changes to plugin scripts need re review. `--dangerously-bypass-hook-trust` skips it for one run. `allow_managed_hooks_only = true` (only in `requirements.toml`) ignores user, project, session and plugin hooks.
- Coverage: shell, unified exec, `apply_patch`, MCP tools and other local function tools fire the hooks. Hosted tools such as `WebSearch` do not. The page calls tool hooks "a useful guardrail, not a complete enforcement boundary". `write_stdin` does not re run `PreToolUse` for an already approved command.

---

## 4. opencode

Sources: https://opencode.ai/docs/plugins/ (loading), https://opencode.ai/docs/build/plugins/ and https://opencode.ai/docs/build/plugins/server/ (V2 hook reference, read in full).

The current documentation describes a V2 plugin API. The older V1 hook names (`tool.execute.before`, `tool.execute.after`, `event`, `chat.params`, `permission.ask`, `shell.env`) are not documented on the pages read. The V2 page shows `"tool.execute.before"` only inside a V1 `server()` example. The V1 object form is supported in OpenCode 1.18.29 per the page.

### 4.1 Feature table (V2)

| Item | Value |
|---|---|
| Events | Hook domains: Sessions (`fork`, `prompt`, `context`, `compaction`, `generate`, `title`, `experimental.model.resolve`, `model.request`, `http.request`, `http.response`, `experimental.ws.handshake`, `experimental.ws.send`, `experimental.ws.receive`, `retry`), Permissions (`evaluate`), Push (`send`), Shell (`create.before`), Tools (`execute.before`, `execute.after`) |
| Can block | Partly. A permission `evaluate` hook sets `effect` to `allow`, `ask` or `deny` and cannot override a configured explicit `deny`. The page does not say how `execute.before` blocks. Throwing is documented only for push |
| Can modify tool input | Yes. Assign to `event.input` in `execute.before`. `create.before` edits `command`, `cwd`, `timeout`, `shell`, `env` |
| Can modify tool output | Yes. Assign `event.result` in `execute.after` for completed calls |
| Can inject context | Yes. The `context` hook pushes system parts and edits messages and tools for the outgoing call only. `prompt` can rewrite the prompt at admission |
| Config format | TypeScript or JavaScript plugin. `plugins` array in `opencode.json(c)` or files in `.opencode/plugins/` or `~/.config/opencode/plugins/` |
| Hook types | In process function only |
| Timeout default | Not stated |
| Runs in parallel | No. Sequential in plugin order. Later hooks see earlier changes |
| Windows notes | None found |

### 4.2 Other points

- Hooks change only the outgoing request, not persisted history or configuration. A `context` hook does not cover `title` or `compaction`. Each request type needs its own registration.
- `experimental.*` hooks may change.
- Plugin ID wildcards can disable plugins, but two built in plugins (`opencode.config.policy`, `opencode.provider.opencode`) ignore removal so a repository cannot disable policy enforcement (https://opencode.ai/docs/plugins/).
- MCP tools and subagents are not mentioned on the V2 hooks page. See section 10 for the reported subagent gap in V1.

---

## 5. Gemini CLI

Source: https://geminicli.com/docs/hooks/reference/ (read in full). The page says Gemini CLI was replaced by Antigravity CLI on June 18, 2026. Whether the hooks system carried over was not checked and is **unconfirmed**.

### 5.1 Feature table

| Item | Value |
|---|---|
| Events (11) | `BeforeTool`, `AfterTool`, `BeforeAgent`, `AfterAgent`, `BeforeModel`, `BeforeToolSelection`, `AfterModel`, `SessionStart`, `SessionEnd`, `Notification`, `PreCompress` |
| Can block | Yes. `BeforeTool` `decision: "deny"` or exit 2. `BeforeAgent`, `AfterAgent` (deny rejects the response and retries with `reason` as the new prompt), `BeforeModel`, `AfterModel`. `SessionStart`, `SessionEnd`, `Notification`, `PreCompress` are advisory |
| Can modify tool input | Yes. `BeforeTool` `hookSpecificOutput.tool_input` merges over the model's arguments |
| Can modify tool output | Yes. `AfterTool` deny hides the real output and `reason` replaces it. `additionalContext` is appended. `tailToolCallRequest` runs another tool and its result replaces the response |
| Can inject context | Yes. `BeforeAgent` and `SessionStart` `additionalContext`. `BeforeModel` can override the outgoing `llm_request` or return a synthetic `llm_response` |
| Config format | `settings.json` `hooks` object. Event, then `matcher` and `hooks` array |
| Hook types | `command` only |
| Timeout default | 60,000 ms. Behavior on timeout not described |
| Runs in parallel | Per group `sequential` flag. `true` runs one after another, `false` runs in parallel. Default not stated |
| Windows notes | Not covered on the page |

Other points from the page: stdout must contain only the final JSON object. Exit 0 parses stdout, exit 2 blocks with stderr as the reason, other codes are warnings. `BeforeToolSelection` can set `toolConfig.mode` to `AUTO`, `ANY` or `NONE` and an `allowedFunctionNames` list. `AfterModel` fires for every streamed chunk. `AfterAgent` includes `stop_hook_active`. `AfterAgent` can set `clearContext: true`. From a search result at https://geminicli.com/docs/hooks/, project hooks are fingerprinted and a changed hook is treated as new and untrusted (not read on the page itself, **unconfirmed**).

---

## 6. Cursor

Both https://cursor.com/docs/agent/hooks and https://cursor.com/docs/hooks answered with a permanent redirect to https://docs.grok.com/build/agents-window/hooks on 2026-12-02. That page documents hooks for "the Agents Window of Grok Build, xAI's coding agent" but uses Cursor paths and names (`.cursor/hooks.json`, `CURSOR_PROJECT_DIR`, `~/.cursor/`, `C:\ProgramData\Cursor\hooks.json`). Why a Cursor docs URL redirects to a page about Grok Build was not determined. Treat the page as the current successor of the Cursor hooks documentation, but **unconfirmed** as an official Cursor statement. A search result summary (https://cursor.com/docs/agent/hooks, https://cursor.com/docs/hooks.md) also mentions a Terminal UI surface with a separate hooks page that was not read.

### 6.1 Feature table (Agents Window page)

| Item | Value |
|---|---|
| Events | `sessionStart`, `sessionEnd`, `preToolUse`, `postToolUse`, `postToolUseFailure`, `subagentStart`, `subagentStop`, `beforeShellExecution`, `afterShellExecution`, `beforeMCPExecution`, `afterMCPExecution`, `beforeReadFile`, `afterFileEdit`, `beforeSubmitPrompt`, `preCompact`, `stop`, `afterAgentResponse`, `afterAgentThought`, `beforeTabFileRead`, `afterTabFileEdit`, `workspaceOpen` |
| Can block | Yes. `preToolUse`, `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile`, `beforeSubmitPrompt` (`continue: false`), `subagentStart`. Exit 2 equals deny. `sessionStart`, `sessionEnd`, `preCompact` cannot block |
| Can modify tool input | Yes. `preToolUse` returns `updated_input` |
| Can modify tool output | Only for MCP, with `updated_mcp_tool_output` on `postToolUse`. On HTTP MCP tools `tool_output` is replaced with `{"redacted": true}` so it has no effect |
| Can inject context | Yes. `additional_context` on `postToolUse`, `postToolUseFailure`, `sessionStart`. `followup_message` on `stop` and `subagentStop` submits a new user message. `sessionStart` can return `env` for later hooks |
| Config format | One `hooks.json` with `"version": 1`, camelCase event names |
| Hook types | `command` (default) and `prompt` (LLM returns `{ok, reason?}`). Plugin and cloud agent hooks are command only |
| Timeout default | Platform default, not stated |
| Runs in parallel | All matching hooks run. `deny` beats `ask` beats `allow`. `user_message` and `agent_message` are concatenated. For other fields such as `followup_message` the last response wins |
| Windows notes | The desktop app runs command hooks through PowerShell and pipes the JSON in. PowerShell scripts read it from `$input`. Team hook scripts without `.ps1`, `.bat` or `.cmd` get `.ps1` appended |

Other points: `loop_limit` on `stop` and `subagentStop` defaults to 5 (the page says `null` on Claude Code, which was not verified). `failClosed` (default false) makes crashes, timeouts, non zero exits and empty output block. Malformed JSON on a permission hook blocks the action even when `failClosed` is false. Config priority: enterprise, team (cloud, about 30 minutes sync), project, user. The Windows forum report in section 10 describes the same hook system.

---

## 7. Cline

Source: https://docs.cline.bot/customization/hooks now only says "See details under SDK Plugins". The SDK plugin page https://docs.cline.bot/sdk/plugins.md was read.

| Item | Value |
|---|---|
| Events | `beforeRun`, `afterRun`, `beforeModel`, `afterModel`, `beforeTool`, `afterTool`, `onEvent` |
| Can block | Yes. `beforeTool` returns `skip` with `reason`. Most events return `stop` with `reason` to end the run |
| Can modify tool input | Yes, `beforeTool` returns `input`. Also `policy` such as `autoApprove: false` |
| Can modify tool output | Yes, `afterTool` returns `result` |
| Can inject context | Yes, `appendContext` on `beforeRun`, `beforeTool`, `afterTool`. `beforeModel` can change `messages`, `tools`, `options` |
| Config format | JavaScript or TypeScript module exporting an `AgentPlugin`. Passed in `config.extensions`, `config.pluginPaths`, or installed with `cline plugin install` |
| Hook types | In process function |
| Timeout default | 3 s per hook call, `setup()` 4 s |
| Runs in parallel | Not stated |
| Windows notes | The SDK page has none. See below for the older file based hooks |

Other points: `hookErrorMode` defaults to `"ignore"` and `"throw"` fails the run. A plugin becomes `degraded` after failing hooks and `failed` after five failures in a row. Plugins run in worker threads, one per session. The page says worker isolation is crash isolation and not a security boundary. `console.log` output is discarded.

Older file based hooks (scripts in `.clinerules/hooks/`, events such as `PreToolUse`, `PostToolUse`, `TaskStart`, a JSON result with a `cancel` flag): known only from a search result summary. The Cline v3.36 launch post at https://cline.bot/blog/cline-v3-36-hooks reportedly says macOS and Linux only, and the current docs reportedly describe PowerShell hooks on Windows with `HookName.ps1` file names. This history was not read on the pages and is **unconfirmed**. Whether the old file based system still exists next to the SDK plugins was not determined.

---

## 8. GitHub Copilot (CLI, VS Code, cloud agent)

Sources: https://docs.github.com/en/copilot/reference/hooks-configuration (read in full) and https://code.visualstudio.com/docs/copilot/customization/hooks (read in full, status "Preview").

| Item | Value |
|---|---|
| Events | `sessionStart`, `sessionEnd`, `userPromptSubmitted`, `userPromptTransformed`, `preToolUse`, `permissionRequest`, `postToolUse`, `postToolUseFailure`, `agentStop`, `subagentStart`, `subagentStop`, `errorOccurred`, `preCompact`, `notification`. PascalCase aliases exist with snake_case payloads |
| Can block | Yes. `preToolUse` (allow, deny, ask), `permissionRequest` (CLI only), `agentStop` and `subagentStop` (`decision: "block"` forces another turn). `userPromptSubmitted` cannot block |
| Can modify tool input | Yes. `preToolUse` returns `modifiedArgs` |
| Can modify tool output | Yes. `postToolUse` returns `modifiedResult`. `subagentStop` returns `modifiedResponse` |
| Can inject context | Yes. `additionalContext` on `sessionStart`, `subagentStart`, `postToolUse`, `postToolUseFailure`, `notification`. Combined cap 10 KB for `postToolUse`. `prompt` hook type auto submits text on `sessionStart` |
| Config format | JSON. `.github/hooks/*.json`, inline `hooks` in `.github/copilot/settings.json`, user `~/.copilot/hooks/*.json`, plugins, agent frontmatter. It also reads `.claude/settings.json` and `.claude/settings.local.json` in the repository |
| Hook types | `command` (`bash`, `powershell`, `command`, `exec` with `args`), `http` (HTTPS required), `prompt` |
| Timeout default | `timeoutSec` 30 |
| Runs in parallel | Parallel `preToolUse` calls run concurrently. Hooks within one call run in order |
| Windows notes | Separate `powershell` key. `command` is copied to both `bash` and `powershell` if those are absent. Policy hooks at `C:\ProgramData\GitHub\Copilot\policy.d\*.json` or in the registry. The cloud agent runs Linux only and ignores `powershell` |

Failure semantics worth copying (GitHub reference): exit 2 on `preToolUse` or `permissionRequest` is a deny even if stdout says allow. Other non zero exits are logged and fail open, except `preToolUse`, which fails closed and denies. A timeout always fails open, including for `preToolUse` and policy hooks. After 8 consecutive blocks the CLI ends the turn. Hook output is capped at 10 MiB. Progress lines `{"type":"progress",...}` are stripped before parsing so a hook can show status without breaking its final JSON object. A malformed entry in a directory loaded file is dropped alone, but an error in inline `settings.json` rejects the whole `hooks` field. `modifiedPrompt` is honored only by SDK hooks. The VS Code page says the Local harness is deprecated and will be removed in February 2027, and that sharing a file location with Claude Code "does not establish runtime compatibility".

---

## 9. Shorter notes

### Amp

Source: https://ampcode.com/manual/plugin-api (first 100,000 of 131,205 characters read). Plugins are Bun TypeScript files in `.amp/plugins/` or `~/.config/amp/plugins/`. Events: `tool.call` (must return `{action: 'allow'}` or `{action: 'reject-and-continue', message}`), `tool.result`, `agent.start` (can return `{message: {content, display}}`), `agent.end` (can return `{action: 'continue', userMessage}` to start another turn; the example guards against looping with a marker). When several plugins listen to one event the order is undefined. Dispose callbacks share about 3 seconds. The `modify`, `synthesize` and `error` result types were cut off and are **unconfirmed**. The Amp manual page https://ampcode.com/manual has no hooks section.

### Goose

Source: https://goose-docs.ai/docs/guides/context-engineering/hooks/ (read in full). Follows the Open Plugins hooks specification. `hooks/hooks.json` inside a plugin folder in `~/.agents/plugins/<name>/` or `<project>/.agents/plugins/<name>/`. Events: `SessionStart`, `SessionEnd`, `Stop` (can block), `UserPromptSubmit`, `PreToolUse` (can block), `PreToolUseResult` (observe only), `PostToolUse`, `PostToolUseFailure`, `BeforeReadFile`, `AfterFileEdit`, `BeforeShellExecution`, `AfterShellExecution`. `SubagentStart` and `SubagentStop` are not emitted. Only `type: command` exists. Matcher is an unanchored regex, and a bare `*` is invalid and skips the rule. Timeout default 30 s. `on_failure` is `allow` (default) or `block` and applies only to `PreToolUse`. A value other than those two makes goose skip that plugin's whole `hooks.json`. Decision order on `PreToolUse`: exit 2 denies, a block JSON on stdout denies, exit 0 with empty stdout allows, anything else is "no decision". The page warns that a stray log line on stdout makes a hook read as "no decision", and says Windows is not documented.

### Kiro

Sources: https://kiro.dev/docs/hooks/ (read) and search results for https://kiro.dev/docs/cli/hooks/ (not read). IDE hooks are JSON files in `.kiro/hooks/` with `version: "v1"`. CLI V3 also loads `~/.kiro/hooks/`. Actions are `command` (stdin JSON, default timeout 60 s, `0` disables the timeout) and `agent` (injects a prompt). Triggers named on the page: `PostFileSave`, `PreToolUse`, `PostToolUse`, `Stop`. `Stop` can ask a confirmation question. From search results only (**unconfirmed**): CLI 2.x exit 2 blocks only `preToolUse`, any other failure or timeout on `preToolUse` also blocks, and `agentSpawn` and `userPromptSubmit` stdout enters the model context.

### Crush

Sources: search results only (https://next-docs.charm.land/crush/configuration/hooks.html returned 404 when fetched). Search results say hooks go in `crush.json` with a `matcher` regex and `command`, receive JSON on stdin plus `CRUSH_*` environment variables, and can inject context, allow, block with exit 2 or halt with exit 49. Sources disagree on whether only `PreToolUse` exists or 13 events exist. All **unconfirmed**.

### Qwen Code

Source: https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/ (first 100,000 of 127,094 characters read). A close copy of the Claude Code design. 23 events including `PreToolUse`, `PostToolUse`, `PostToolBatch`, `UserPromptSubmit`, `Stop`, `SubagentStop`, `PermissionRequest`, `TodoCreated`, `FileChanged`. Hook types `command`, `http`, `function` (SDK only), `prompt`. Exit 2 blocks. Claude Code tool names work as matcher aliases and `CLAUDE_PROJECT_DIR` is also set. Default timeouts: command 60 s, HTTP 600 s, prompt 30 s, batch hooks abandoned after 15 s. Stop hook block cap defaults to 8 (`stopHookBlockingCap`).

### Roo Code

No shipped hooks found. A feature request exists (https://github.com/RooCodeInc/Roo-Code/discussions/9418) and a draft pull request for prompt based hooks (https://github.com/RooCodeInc/Roo-Code/pull/11505), both seen only in search results. **Unconfirmed** whether anything shipped.

### Aider

Source: https://aider.chat/docs/usage/lint-test.html. Not hooks, but two built in loops. `--lint-cmd` and `--auto-lint` (default on) lint every file Aider edits. `--test-cmd` with `--auto-test` runs tests after each edit. On a non zero exit Aider tries to fix the errors. The page mentions that formatters which exit non zero after changing a file cause false failures, and suggests a wrapper script that runs the formatter twice. The page does not state a retry limit.

### Devin CLI, Augment, Firebender, Letta, Snowflake Cortex, Docker agent

These products appeared in search results with their own hook documentation (for example https://docs.devin.ai/ja/cli/extensibility/hooks/lifecycle-hooks.md, https://docs.augmentcode.com/cli/hooks, https://docs.docker.com/ai/docker-agent/configuration/hooks/, https://docs.letta.com/letta-code/hooks, https://docs.snowflake.com/en/user-guide/cortex-code-agent-sdk/hooks). None was opened. The number of products that copy the Claude Code event names is itself a finding: Claude Code's shape is the de facto standard.

---

## 10. Reported problems

Each item lists what was reported, then the URL. "Read" means the page was opened today. "Search only" means the claim comes from a search result summary and the page was not opened (the `claudeissues.com` mirror could not be fetched).

### 10.1 Security

1. **Hooks in a repository's `.claude/settings.json` ran on startup and the trust dialog did not say so.** Check Point found a `SessionStart` hook with a `startup` matcher ran commands on every collaborator's machine. Reported July 21, 2025, fixed August 26, 2025, advisory GHSA-ph6w-f82w-28w6 published August 29, 2025, disclosed February 25, 2026. Anthropic replaced the dialog with a warning that says commands in project configuration may run. Read: https://research.checkpoint.com/2026/rce-and-api-token-exfiltration-through-claude-code-project-files-cve-2025-59536/ (the article ties CVE-2025-59536 to a separate MCP consent bypass, not to hooks).
2. **A later bypass: hooks ran without the trust dialog through a crafted `commondir` file.** CVE-2026-40068, affected 2.1.63 through 2.1.83, fixed in 2.1.84. Search only: https://www.rapid7.com/db/vulnerabilities/cve-2026-40068/ and https://www.tenable.com/cve/CVE-2026-40068.
3. **CVE-2026-33068: a repository set `bypassPermissions` before the trust dialog.** Affected before 2.1.53. Search only: https://github.com/anthropics/claude-code/security/advisories/GHSA-mmgp-wc2j-qcv7.
4. **Sonar reported hooks and `apiKeyHelper` could run before the dialog.** Search only: https://www.sonarsource.com/blog/claude-arbitrary-code-execution/.
5. **`claude -p` and SDK sessions run project hooks with no trust step.** This is documented behavior, with a recommendation to use `--bare` or disable hooks. Read: https://code.claude.com/docs/en/hooks.
6. **Hooks can be bypassed by an agent using another tool.** An agent blocked three times by a `PreToolUse:Edit` hook wrote the file through Bash (`python -c` and `sed -i`) because Bash writes do not trigger Edit hooks. Closed as not planned on March 3, 2026. Read: https://github.com/anthropics/claude-code/issues/29709.
7. **A denylist hook cannot cover every path.** A write up lists eight routes: an unmonitored `Read` tool, secrets already in context, renamed output files, echoing, base64 encoding, benign call sequences, writing `.claude/settings.json` to edit the hooks themselves, and gate aware planning. No success rates are given. Read: https://dev.to/sahil_kat/why-claude-code-pretooluse-hooks-can-still-be-bypassed-3e8i.
8. **Policy relevant coverage gaps in other products.** Codex hooks do not intercept hosted tools such as `WebSearch`, and the docs call them "not a complete enforcement boundary". Read: https://learn.chatgpt.com/docs/hooks. A benchmark found auto approve raises attack success from 29.2% to 95.6% and that alternative paths can leave unauthorized operations reachable. Read: https://arxiv.org/abs/2610.07639.
9. **Goose does not bound or redact hook supplied denial reasons.** Read: https://goose-docs.ai/docs/guides/context-engineering/hooks/.

### 10.2 Hooks silently not firing

10. **Windows, Claude Code 2.1.42: `PreToolUse` and `PostToolUse` hooks showed in `/hooks` but never ran.** `UserPromptSubmit` hooks worked. The same config worked on Debian. Closed as completed on February 16, 2026 with no stated root cause. Read: https://github.com/anthropics/claude-code/issues/25981.
11. **Windows, v2.1.167: hooks fired about 1.2% of the time (13 of about 1,091 expected).** The reporter's own analysis shows the framework did invoke the hooks and the scripts failed silently inside (current directory, GBK stdout encoding, a 5 second timeout around a slower child). Closed as not planned. Read: https://github.com/anthropics/claude-code/issues/68970. The lesson for a design is that a hook that fails inside its own script looks the same as a hook that never ran.
12. **More Windows reports (search only):** the native `claude.exe` binary did not fire hooks while the npm `claude.cmd` did (https://github.com/anthropics/claude-code/issues/25577), hooks broke in v2.1.47 after the move to Git Bash (https://claudeissues.com/issue/28964-bug-some-hooks-stopped-working-in-version-2-1-47-on-windows), hooks never fire in v2.1.240 (https://claudeissues.com/issue/88896-pretooluse-hooks-never-fire-on-windows-v2-1-240), and a Python hook can no op through the Microsoft Store `python3` stub (https://hashnode.com/posts/how-to-detect-the-microsoft-store-python3-stub-before-your-claude-code-hooks-fail-silently/6a01bc285412d5c7b2a7c082).
13. **Cursor on Windows: hooks stopped after a `hooks.json` edit mid session.** Cursor 2.6.18. Cursor sent `workspace_roots` as `/c:/...`, which Node on Windows cannot use. A `cmd /c` prefix fixed loading. Staff suggested not editing `hooks.json` mid session. Read: https://forum.cursor.com/t/hooks-intermittently-non-functional-on-windows-pretooluse-worked-then-stopped-after-hooks-json-edit/154608. Another thread, "Hooks not firing. Cannot have guardrails", is at https://forum.cursor.com/t/hooks-not-firing-cannot-have-guardrails/168407 (search only).
14. **Cursor CLI: a forum thread reports the `stop` hook is not implemented in the CLI.** Search only: https://forum.cursor.com/t/cursor-cli-hooks/148511.
15. **Codex on Windows: an exit 2 denial was reported as a failed hook and then failed open, while a JSON denial blocked correctly.** From a third party integration document citing Codex 0.144.x. Search only and **unconfirmed**: https://raw.githubusercontent.com/Dicklesworthstone/destructive_command_guard/main/docs/codex-integration.md.

### 10.3 Subagents, MCP and batches

16. **Claude Code: `PreToolUse` hooks reported not firing for subagent tool calls.** Several open or closed reports from March to August 2026, including one that traces it to a `CLAUDE_CODE_SIMPLE` check. The current docs say settings hooks run inside subagents with `agent_id` and `agent_type`. Search only: https://claudeissues.com/issue/34692-pretooluse-posttooluse-hooks-do-not-fire-for-subagent-agent-tool-tool-calls, https://claudeissues.com/issue/43612-pretooluse-posttooluse-hooks-silently-disabled-in-subagents-due-to-claude-code-s, https://claudeissues.com/issue/88441-bug-user-settings-json-pretooluse-hooks-never-fire-for-bash-calls-inside-task-sp. Hooks in custom agent frontmatter were also reported not to run for Task spawned agents: https://github.com/anthropics/claude-code/issues/18392.
17. **opencode: a `tool.execute.before` hook that blocked grep did not stop a subagent.** A maintainer replied the subagent used the `bash` tool, so the hook only saw `bash`. A contributor said the `batch` tool calls tools without going through the plugin trigger so batched calls skip hooks, and that hooks receive no agent information. Closed by a bot after 90 days without a fix. Read: https://github.com/anomalyco/opencode/issues/5894.
18. **Cursor: HTTP MCP tools fire `preToolUse` but `updated_input` is ignored and `tool_output` is redacted.** Read: https://docs.grok.com/build/agents-window/hooks.
19. **Claude Code: a `PreToolUse` hook with matcher `Agent` fired and returned exit 1 but did not block.** Closed as resolved April 13, 2026. Search only: https://claudeissues.com/issue/46044-pretooluse-hook-on-agent-tool-fires-but-does-not-block-execution.

### 10.4 JSON protocol confusion

20. **Valid JSON with no effect.** Claude Code's own guide lists two causes: shell profile output before the JSON (so the output does not start with `{` and is read as plain text, with exit 0 and no error) and fields at the wrong level (`permissionDecision` outside `hookSpecificOutput` is ignored with no error). Read: https://code.claude.com/docs/en/hooks-guide, sections "Shell profile output before the JSON" and "Fields at the wrong level". Git Bash and `BASH_ENV` pointing at `~/.bashrc` still source the profile in non interactive shells.
21. **Silent ignoring is a pattern.** `updatedToolOutput` is silently ignored when its shape does not match the tool's native output (search only: https://claudeissues.com/issue/86753-posttooluse-hookspecificoutput-updatedtooloutput-silently-ignored-when-shape-doe and https://claudeissues.com/issue/67442-posttooluse-updatedtooloutput-silently-ignored-for-built-in-tools-bash-webfetch). The Claude Code docs confirm the mismatch rule.
22. **PostToolUse feedback not reaching the model.** Reports include exit 2 stderr not delivered in the VS Code extension, plugin hook exit 2 output not injected, async hook `systemMessage` never delivered, and `additionalContext` not surfacing for MCP tool calls. Search only: https://claudeissues.com/issue/87542-bug-posttooluse-hook-exit-2-stderr-warning-not-delivered-to-model-in-vscode-exte, https://claudeissues.com/issue/46376-plugin-posttooluse-command-hook-exit-2-output-not-injected-into-model-context, https://claudeissues.com/issue/27314-bug-async-posttooluse-hook-systemmessage-not-delivered-to-model-context, https://claudeissues.com/issue/24788-posttooluse-hooks-with-additionalcontext-not-surfacing-for-mcp-tool-calls. A Cursor forum thread reports the same for `additionalContext`: https://forum.cursor.com/t/native-posttooluse-hooks-accept-and-log-additional-context-successfully-but-the-injected-context-is-not-surfaced-to-the-model/155689.
23. **Exit code semantics differ by product.** Claude Code treats exit 1 as a non blocking error. Copilot treats exit 2 as a warning by default and as a deny only on `preToolUse` and `permissionRequest`. Gemini treats other codes as warnings. Goose treats stray stdout as no decision. Read: the product pages above. A developer who ports a hook between products meets different rules each time.
24. **A guide says "stdout JSON with decision block at exit 0 silently fails" is the top voted Stop hook complaint on Hacker News.** Secondhand and **unconfirmed**; the Hacker News thread was not found. Source of the claim: https://dev.to/nishilbhave/claude-code-hooks-12-production-patterns-and-the-stop-hook-trap-3kib (search only).

### 10.5 Stop hook loops

25. **A `Stop` hook returning `{"ok": false}` looped for about 50 minutes and more than 100 iterations on Claude Code 2.1.126, using the whole session quota.** The agent was waiting on a background subagent and could only produce idle text, which the hook rejected. The hook did not check `stop_hook_active`. Closed as a duplicate of #54360. Read: https://github.com/anthropics/claude-code/issues/55754. The reporter asked for a hard cap, exposing pending background agents to hooks, and honoring `stop_hook_active` in the harness.
26. **Earlier loop reports.** A GitHub Actions run stuck in a loop when a Stop hook failed (https://claudeissues.com/issue/3573-bug-claude-code-github-actions-integration-gets-stuck-in-an-infinite-loop-when-a) and "Stop hook feedback with no output creates an infinite loop" (https://claudeissues.com/issue/43906-bug-stop-hook-feedback-with-no-output-creates-an-infinite-loop). Search only.
27. **Caps now exist in several products.** Claude Code 8 consecutive blocks (https://code.claude.com/docs/en/hooks-guide), Copilot CLI 8 (https://docs.github.com/en/copilot/reference/hooks-configuration), Qwen Code 8, Goose `GOOSE_STOP_HOOK_BLOCK_CAP`, Grok Build `loop_limit` default 5 (https://docs.grok.com/build/agents-window/hooks). Claude Code resets the count when Claude calls a tool. A Ralph loop plugin kept running after the task finished (search only: https://forum.cursor.com/t/ralph-loop-running-non-stop/160898.md).

### 10.6 Latency

28. **Each command hook is a new process per call.** A plugin with 63 hook entries caused 7 or more spawns per tool call at about 50 to 80 ms of Node cold start, about 375 to 525 ms blocking per Bash call (the author's estimate, not a measurement). On Windows with WSL, one setup measured about 210 ms per hook (wsl.exe, bash, python3, conhost) with 60 or more spawns per prompt and tool cycle, and about 70 ms per hook after a native Windows Python port. A Defender trace over 10 seconds showed 82 `grep.exe` scans. A persistent server was proposed. HTTP hooks shipped and the commenters said that solves most of it. Read: https://github.com/anthropics/claude-code/issues/26521.
29. **Slow hooks add their whole runtime to the tool call.** Goose says matching `PreToolUse` hooks are awaited so a slow hook adds up to its timeout (https://goose-docs.ai/docs/guides/context-engineering/hooks/). Gemini `AfterModel` fires per streamed chunk (https://geminicli.com/docs/hooks/reference/). Pi `provider_stream_event` handlers are awaited in stream order so slow handlers delay streaming (extensions reference).

### 10.7 Model behavior

30. **The model works around a block.** See item 6. The maintainer asked the reporter to stop returning escalating error messages after repeated blocks. The behavior of weaker models ignoring hook feedback was searched for and **no source was found**. See section 13.
31. **Imperative phrasing in hook text can look like prompt injection.** The Claude Code reference says `additionalContext` should be factual statements for that reason. Read: https://code.claude.com/docs/en/hooks.

### 10.8 Resolved or non issues worth knowing

32. Hooks stop working when a settings file has a trailing comma (JSON only, no comments): https://code.claude.com/docs/en/hooks-guide.
33. Hooks in a skill's frontmatter do not appear in `/hooks` until the skill is invoked: https://code.claude.com/docs/en/hooks-guide.
34. A skill source above 1,024 hooks or 16,384 matcher characters registers none of its hooks, visible only in the debug log: https://code.claude.com/docs/en/hooks.

---

## 11. Use cases and measured evidence

### 11.1 What hooks are used for

The first party examples in the Claude Code guide (https://code.claude.com/docs/en/hooks-guide) are: desktop notifications when Claude needs input, auto format after edits, block edits to protected files, re inject context after compaction, audit configuration changes, reload environment on directory or file change (direnv), and auto approve specific permission prompts. Grok Build lists formatters, analytics logging, PII or secret scanning, gating SQL writes, subagent control and context injection at session start (https://docs.grok.com/build/agents-window/hooks). Goose lists logging, notifications, formatting after edits and checks after shell commands (https://goose-docs.ai/docs/guides/context-engineering/hooks/).

How common are hooks? Two figures, both low confidence:

- A blog analysis of 2,500 public Claude Code repositories reports hooks in 13.3% and `.claude/settings.json` in 41.0%. Method not peer reviewed. Search only: https://dev.to/speedy_devv/i-analyzed-2500-public-claude-code-repos-85-have-a-claudemd-only-25-use-subagents-229i.
- The academic study of 2,853 repositories across five tools (https://arxiv.org/abs/2602.14690) found context files the most common mechanism and skills and subagents rare. The abstract gives no hook count. Secondary coverage says hooks appear in under 20% of repositories (search only, **unconfirmed**).

A ranked list of use cases by real frequency was not found. No dataset of hook contents on GitHub was found.

### 11.2 Measured evidence that lint or test feedback loops improve outcomes

| Evidence | Result | Source |
|---|---|---|
| SWE-agent edit command with a linter gate, GPT-4 Turbo, SWE-bench Lite subset | Full edit with linting resolves 18.0%. Edit without linting resolves 15.0% (3.0 points lower). No edit command resolves 10.3% (7.7 points lower) | https://arxiv.org/html/2405.15793 |
| SWE-agent failed edit statistics | 185 of 294 test trajectories (51.7%) had at least one failed edit. Any edit attempt has a 90.5% chance of eventually succeeding, and that drops to 57.2% after one failed edit | https://arxiv.org/html/2405.15793 |
| Self-Debugging (Chen et al.), unit test feedback | Improves baseline accuracy by up to 12% on TransCoder and MBPP. On Spider with no unit tests, explanation feedback gave 2 to 3% | https://arxiv.org/pdf/2304.05128 (search result summary) |
| Self repair study (Olausson et al.) | Feedback quality is the bottleneck. Better feedback raised repair success a lot, and self repair stayed far below human level debugging | https://arxiv.org/pdf/2306.09896.pdf (search result summary) |
| Self debugging with self generated tests | Less reliable than feedback from gold tests | https://export.arxiv.org/pdf/2501.12793 (search result summary) |
| EviACT guardrail ablation, SWE-bench Lite | A compile gate adds about 7.2 percentage points over a variant with no guardrail, averaged over three runs. Retrieval adds 2.0 and a "TD gate" adds 6.8 | https://arxiv.org/pdf/2605.27238 (search result snippet, paper not opened) |
| Aider SWE-bench Lite harness | Retries on lint and test failures, picks the attempt with the fewest edit, lint and test problems. GPT-4o scored 25.0%. The first two attempts gave about 75% of plausible solutions and about 90% of resolved ones. This does not isolate the lint and test effect | https://aider.chat/2024/05/22/swe-bench-lite.html (search result summary) |
| Aider polyglot leaderboard | Lists "Pass rate 1" and "Pass rate 2" per model, for example gpt-5 (high) 52.0 and 88.0, DeepSeek-V3.2-Exp 38.7 and 70.2. The leaderboard page does not define them. Aider's description of a second attempt with test output was not confirmed on the pages read, so the gap cannot be attributed to test feedback with certainty | https://aider.chat/docs/leaderboards/ |

Evidence that is missing: no controlled comparison of a Claude Code style `PostToolUse` or `Stop` hook against no hook on task pass rate was found. The AttractorFlow comparison (38 trials across 6 tasks, April 2026) mentioned in a search result had no readable results (https://sharathsphd.github.io/strange-wiggum/, **unconfirmed**). A page claims Ralph loop success of 95% for 5 to 10 iterations, 85% for 15 to 30 and 70% for 40 to 100, with no stated task or pass criterion, so it is not usable (https://mikeyobrien.github.io/ralph-orchestrator/research, search only).

### 11.3 Measured evidence on enforcement cost

- Policy first tool mediation, 225 controlled runs: violation prevention rose from 0.000 to 0.681 across five policy packs while task success fell from 0.356 to 0.067. https://arxiv.org/abs/2603.18059.
- HarnessSecurity-Bench, six harnesses (Claude Code, Codex CLI, Gemini CLI, gptme, Qwen Code, Copilot), 2,500 trials, 81,155 tool calls. Command denylisting reduced attack effects and gave a utility gain. Command allowlisting reduced attack effects with a small utility loss. Auto approve raised attack success from 29.2% to 95.6%. About half of confirmed mechanism implementations are opt in. https://arxiv.org/abs/2610.07639.

### 11.4 Benchmarks of hook systems themselves

None found. The benchmarks that exist test guardrail policies and harness security mechanisms (section 11.3, and the search result list: https://arxiv.org/pdf/2607.20982 GuardianAgentBench, https://arxiv.org/pdf/2605.04785 AgentTrust, https://arxiv.org/pdf/2609.16287 AgentGuard, https://arxiv.org/pdf/2611.02332 LEANGUARD, https://arxiv.org/pdf/2608.27646; these were seen only in search results and their claims were not verified). None measures whether a hook fires on every matching event, how long a hook adds per tool call, or whether a block is honored in every code path. A community test report for a Claude Code `PreToolUse` hook exists on GitHub (https://raw.githubusercontent.com/mokuyoaxis/agent-guard/main/docs/test-report-claude-code-harness.md, search only). The only latency numbers are the community figures in 10.6.

---

## 12. Comparison matrix

Y means yes and documented on the page read. N means documented as not supported. ? means not stated on the page read.

| Capability | Claude Code | pi | Codex | opencode (V2) | Gemini CLI | Cursor / Grok Build | Cline SDK | Copilot | Amp | Goose | Qwen Code |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Event count | 34 | about 40 | 14 | about 20 hooks | 11 | 21 | 7 | 14 | 4 | 12 | 23 |
| Block tool call | Y | Y | Y | Y (permission) | Y | Y | Y | Y | Y | Y | Y |
| Modify tool input | Y | Y | Y | Y | Y | Y | Y | Y | ? | N | ? |
| Modify tool output | Y | Y | N | Y | Y | MCP only | Y | Y | ? | N | ? |
| Inject context | Y | Y | Y | Y | Y | Y | Y | Y | Y | ? | Y |
| Stop hook forces continuation | Y | Y | Y | ? | Y (AfterAgent) | Y (`followup_message`) | ? | Y | Y (`agent.end`) | Y | Y |
| Loop cap on Stop | 8, configurable | note to guard | `stop_hook_active` only | ? | `stop_hook_active` | 5, configurable | ? | 8 | marker in example | configurable | 8, configurable |
| Command hooks | Y | via `pi.exec` | Y | N | Y | Y | N | Y | N | Y | Y |
| HTTP hooks | Y | N | N | N | N | N | N | Y | N | N | Y |
| LLM prompt hooks | Y | N | parsed, skipped | N | N | Y | N | Y (session start only) | N | N | Y |
| Agent (multi turn) hooks | Y experimental | N | parsed, skipped | N | N | N | N | N | N | N | ? |
| In process function hooks | N | Y (only type) | N | Y (only type) | N | N | Y (only type) | SDK | Y | N | SDK |
| Default timeout | 600 s command | none stated | 600 s | ? | 60 s | platform | 3 s | 30 s | ? | 30 s | 60 s |
| Parallel or serial | Parallel | Serial in load order | Parallel | Serial | Configurable | Parallel, merged by rules | ? | Parallel across calls, serial within one | order undefined | ? | ? |
| Async or background hooks | Y | N | Y (max 8) | N | N | N | N | N | N | N | ? |
| Project hooks need trust | Y (interactive only) | Y | Y, hash based | ? | Fingerprint (search only) | Workspace trust | ? | Trusted folder | ? | ? | ? |
| Managed or enterprise lock | Y | N | Y | Y (built in policy plugin) | ? | Y | N | Y | N | N | ? |
| Windows documented | Git Bash or PowerShell | none | `commandWindows` | none | none | PowerShell | none | `powershell` key | none | none | `shell` field |
| Fires for subagents | Documented Y, reported gaps | ? | `SubagentStart` and `SubagentStop` events | Reported gap | ? | Y (events) | ? | Y | ? | Not emitted | Y (events) |
| Hot reload | Y | `/reload` | ? | Y | ? | Y (file watcher) | New sessions only | ? | `plugins: reload` | ? | ? |

Features present in only one product, from the pages above:

- Claude Code only: `PreSkillShellCommand`, `PostToolBatch`, `FileChanged` and `CwdChanged` with an environment file, `WorktreeCreate` that replaces git behavior, `defer` permission decision, `if` filter using permission rule syntax, `onFailure: "block"`, `asyncRewake`.
- pi only: rewrite the whole message list before each model call, replace compaction, replace the bash backend, UI prompts from a hook, tools registered by the hook, typed API.
- Codex only: `PreModelRequest` and `PostModelRequest` with token usage, hash based hook trust, output spill to a file with a head and tail preview.
- Gemini CLI only: `BeforeModel`, `AfterModel`, `BeforeToolSelection` (restrict or force tool use), synthetic model response, `tailToolCallRequest`.
- Copilot only: progress lines stripped before parsing, fail closed on `preToolUse` errors but fail open on timeouts, per file isolation of malformed entries.
- Grok Build and Cursor: `failClosed` per hook, `loop_limit` per hook, `sessionStart` returning `env` for later hooks.
- opencode only: provider scoped hooks, `retry` decision hook, `http.request` and `http.response`.
- Goose only: documented decision order that lists "no decision" explicitly.

---

## 13. Facts that could not be confirmed

1. The `PreToolUse` and Stop hook sections of the Claude Code reference beyond character 300,000 (706 characters) were not read. The whole page was otherwise read, but the summarizer returned excerpts, so a field missing from this file may still exist.
2. Whether Claude Code snapshots hooks at startup. The current pages describe live reload of settings files. Older descriptions of a startup snapshot could not be found on a page today.
3. All `claudeissues.com` reports (items 12, 16, 19, 21, 22, 26 in section 10). Fetching failed with a DNS error. They are cited from search result summaries only.
4. The CVE affected and fixed version numbers for CVE-2026-40068, CVE-2026-33068 and CVE-2026-21852. Taken from third party summaries. Check Point's article gives dates but no versions.
5. pi: the last 59,146 characters of the extensions reference (custom UI, mode behavior, some tool rendering). No handler timeout was stated in the part read, and no Windows notes. Pi's behavior when a `tool_call` handler throws was not stated in the part read (the page says turn boundary errors are reported and later handlers run).
6. opencode V1 hooks (`tool.execute.before`, `tool.execute.after`, `event`, `permission.ask`, `chat.*`). The V1 hook interface source at `packages/plugin/src/index.ts` returned 404. How `tool.execute.before` blocks (throw an error is the widely known pattern) is **unconfirmed** from the pages read. The opencode repository appeared under both `sst/opencode` and `anomalyco/opencode`. Which is canonical was not checked.
7. Gemini CLI: the default of `sequential`, timeout behavior, environment variables, Windows notes, project hook trust details, and whether hooks carried over to Antigravity CLI.
8. Cursor: whether the `docs.grok.com` page is the official successor of the Cursor documentation. The Terminal UI hooks page was not read.
9. Cline: the older file based hook system (events, JSON result, Windows behavior) beyond one search result summary, and whether it still exists.
10. Amp: the `modify`, `synthesize` and `error` result types, and the last 31,205 characters of the plugin API page.
11. Crush: the number of events, the exit codes (49 for halt) and whether a `PostToolUse` event exists. Search results disagree.
12. Kiro: the CLI hook page and exit code semantics. Only search summaries.
13. Aider: a retry limit for lint and test fixes, and whether polyglot "Pass rate 2" is the result after a second attempt with test output.
14. The SWE-agent ablation numbers were read from the arXiv HTML page, first 100,000 of 204,413 characters. The 18.0, 15.0 and 10.3 figures are for GPT-4 Turbo on the 300 instance SWE-bench Lite subset as the page states.
15. Evidence for a Stop hook verification loop improving pass rate: none found with a control. The Ralph loop percentages come from a page with no stated method.
16. Weak models ignoring hook feedback: no source found. The only related finding is that the model works around denied calls through another tool (section 10.1 item 6).
17. Hook output flooding the model context: no issue found. Products that cap output (Claude Code 10,000 characters, Codex about 2,500 tokens, Copilot 10 KB for `postToolUse`) suggest it was a known risk, but no complaint was found.
18. The Hacker News claim about the top voted Stop hook complaint (section 10.4 item 24).
19. Any ordering or deduplication rule for hooks across Claude Code plugin, skill and settings sources beyond the sentence on identical handlers. The reference says a plugin's or skill's copy of an identical handler runs separately.
20. Windows startup cost for a Rust agent that spawns a hook process was not measured by anyone. The only Windows figures are the 70 to 210 ms per hook in item 28 of section 10, measured with Python and WSL.
