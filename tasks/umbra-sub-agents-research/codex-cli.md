# OpenAI Codex CLI sub agents: source verified account

Commit read: `9596d6e4c133bab37753d10b1595fc7c8d772d38` (shallow clone of github.com/openai/codex, HEAD dated 2026-12-13). All `[SOURCE]` paths are relative to `codex-rs/` and carry that commit. Line numbers are given where I checked them; otherwise the file is named. The clone was only read.

Terminology: the source calls the feature "collab" (feature key `multi_agent`, enum `Feature::Collab`) and "MultiAgent v1 / v2 / v3" (`MultiAgentVersion`) [SOURCE protocol/src/protocol.rs:3577 @9596d6e]. Spawned children are "threads" with `SubAgentSource::ThreadSpawn`.

## 1. Invocation

**Feature flags and defaults.**
- `Feature::Collab`, key `multi_agent`, stage `Deprecated`, `default_enabled: true`. It selects v1. [SOURCE features/src/lib.rs:1875-1880 @9596d6e]
- `Feature::MultiAgentV2`, key `multi_agent_v2`, stage `Stable`, `default_enabled: false`. It selects v2. [SOURCE features/src/lib.rs:1881-1885 @9596d6e]
- `[agents] enabled` "Whether multi-agent tools are enabled. Defaults to true. An enabled `features.multi_agent_v2` setting takes precedence." [SOURCE config/src/config_toml.rs (AgentsToml) @9596d6e]
- Version choice: `multi_agent_version_override` returns V2 when `MultiAgentV2` is on, Disabled when `agents.enabled=false`, otherwise falls to V1 when `Collab` is on. [SOURCE core/src/config/mod.rs:1889-1916 @9596d6e]
- The model catalog can also choose the version per model (`multi_agent_version_for_model`, mod.rs:1918). V3 exists in the enum and has a few branches ("V3 workers report successful results themselves", `stop_agent` tool), but I found no feature flag in the list that enables it directly. [INFERENCE] V3 is selected only through the model catalog.
- Official docs: "Current Codex releases enable subagent workflows by default." [DOCS https://learn.chatgpt.com/docs/agent-configuration/subagents (the old developers.openai.com/codex/multi-agent URL redirects here)]
- The removed flags `multi_agent_mode` and `enable_fanout` (SpawnCsv) are `Stage::Removed`. [SOURCE features/src/lib.rs:1947-1958 @9596d6e]

**v1 tools** (namespace `multi_agent_v1`, description "Tools for spawning and managing sub-agents.") [SOURCE core/src/tools/handlers/multi_agents_spec.rs:13-14 @9596d6e]:

| Tool | Parameters (required in bold) | Result |
|---|---|---|
| `spawn_agent` | `message` or `items`, `agent_type`, `fork_context` (bool), `model`, `reasoning_effort`, optional `service_tier`. No required list. | `{agent_id, nickname}` |
| `send_input` | **`target`** (agent id), `message` or `items`, `interrupt` (bool) | `{submission_id}` |
| `wait_agent` | **`targets`** (array of ids), `timeout_ms` | `{status: {<id>: AgentStatus}, timed_out}` |
| `close_agent` | **`target`** | `{previous_status}` |
| `resume_agent` | **`id`** | `{status}` |

Parameter descriptions (verbatim) [SOURCE multi_agents_spec.rs:595-640 @9596d6e]:
- `message`: "Initial plain-text task for the new agent. Use either message or items."
- `agent_type`: "Agent type override for the new agent. Omit to inherit the parent agent type with a full-history fork; otherwise, `default` is used." plus the role list.
- `fork_context`: "True forks the current thread history into the new agent; false or omitted starts with only the initial prompt."
- `model`: "Model override for the new agent. Omit unless an explicit override is needed."
- `reasoning_effort`: "Reasoning effort override for the new agent. Omit to inherit the parent effort."

Tool descriptions, v1 (verbatim):
- `send_input`: "Send a message to an existing agent. Use interrupt=true to redirect work immediately. You should reuse the agent by send_input if you believe your assigned task is highly dependent on the context of a previous task." (about 215 characters)
- `wait_agent`: "Wait for agents to reach a final status. Completed statuses may include the agent's final message. Returns empty status when timed out. Once the agent reaches a final status, a notification message will be received containing the same completed status."
- `close_agent`: "Close an agent and any open descendants when they are no longer needed, and return the target agent's previous status before shutdown was requested. Completed agents remain open and count toward the concurrency limit until closed. Don't keep agents open for too long if they are not needed anymore."
- `resume_agent`: "Resume a previously closed agent by id so it can receive send_input and wait_agent calls."

**v1 `spawn_agent` description as the model sees it** (about 3,800 characters of guidance after the model list and the return sentence; roughly 950 tokens by your characters/4 rule). It is built by `spawn_agent_tool_description` [SOURCE multi_agents_spec.rs:735-815 @9596d6e]. Prefix, then the fixed text:

```
<available models block, only when the model catalog is not already in context>
Spawn a sub-agent for a well-scoped task. Returns the spawned agent id plus the user-facing nickname when available. Spawned agents inherit your current model by default. Omit `model` to use that preferred default; set `model` only when an explicit override is needed.
Pick model overrides from the latest <model_catalog> listing.
This spawn_agent tool provides you access to sub-agents that inherit your current model by default. Do not set the `model` field unless the user explicitly asks for a different model. You should follow the rules and guidelines below to use this tool.

Do not spawn sub-agents unless the user or applicable AGENTS.md/skill instructions explicitly ask for sub-agents, delegation, or parallel agent work.
Requests for depth, thoroughness, research, investigation, or detailed codebase analysis do not count as permission to spawn.
[Agent-role guidance below only helps choose which agent to use after spawning is already authorized; it never authorizes spawning by itself.]

### When to delegate vs. do the subtask yourself
- First, quickly analyze the overall user task and form a succinct high-level plan. Identify which tasks are immediate blockers on the critical path, and which tasks are sidecar tasks that are needed but can run in parallel without blocking the next local step. As part of that plan, explicitly decide what immediate task you should do locally right now. Do this planning step before delegating to agents so you do not hand off the immediate blocking task to a submodel and then waste time waiting on it.
- Use a subagent when a subtask is easy enough for it to handle and can run in parallel with your local work. Prefer delegating concrete, bounded sidecar tasks that materially advance the main task without blocking your immediate next local step.
- Do not delegate urgent blocking work when your immediate next step depends on that result. If the very next action is blocked on that task, the main rollout should usually do it locally to keep the critical path moving.
- Keep work local when the subtask is too difficult to delegate well and when it is tightly coupled, urgent, or likely to block your immediate next step.

### Designing delegated subtasks
- Subtasks must be concrete, well-defined, and self-contained.
- Delegated subtasks must materially advance the main task.
- Do not duplicate work between the main rollout and delegated subtasks.
- Avoid issuing multiple delegate calls on the same unresolved thread unless the new delegated task is genuinely different and necessary.
- Narrow the delegated ask to the concrete output you need next.
- For coding tasks, prefer delegating concrete code-change worker subtasks over read-only explorer analysis when the subagent can make a bounded patch in a clear write scope.
- When delegating coding work, instruct the submodel to edit files directly in its forked workspace and list the file paths it changed in the final answer.
- For code-edit subtasks, decompose work so each delegated task has a disjoint write set.

### After you delegate
- Call wait_agent very sparingly. Only call wait_agent when you need the result immediately for the next critical-path step and you are blocked until it returns.
- Do not redo delegated subagent tasks yourself; focus on integrating results or tackling non-overlapping work.
- While the subagent is running in the background, do meaningful non-overlapping work immediately.
- Do not repeatedly wait by reflex.
- When a delegated coding task returns, quickly review the uploaded changes, then integrate or refine them.

### Parallel delegation patterns
- Run multiple independent information-seeking subtasks in parallel when you have distinct questions that can be answered independently.
- Split implementation into disjoint codebase slices and spawn multiple agents for them in parallel when the write scopes do not overlap.
- Delegate verification only when it can run in parallel with ongoing implementation and is likely to catch a concrete risk before final integration.
- The key is to find opportunities to spawn multiple independent subtasks in parallel within the same round, while ensuring each subtask is well-defined, self-contained, and materially advances the main task.
```

Character count of the fixed block from "This spawn_agent tool provides" to the last bullet: 3,794 [measured with `wc -c` on lines 780-812 @9596d6e]. If config sets `usage_hint_text`, the whole guidance block is replaced by that text (the function returns early). [SOURCE multi_agents_spec.rs:787-793 @9596d6e]

**v2 tools** (flat, namespace default `collaboration`; `DEFAULT_MULTI_AGENT_V2_TOOL_NAMESPACE`) [SOURCE core/src/config/mod.rs:292 @9596d6e]:

| Tool | Parameters | Description (verbatim) |
|---|---|---|
| `spawn_agent` | **`task_name`**, **`message`** (encrypted), `agent_type`, `fork_turns` ("none" or "all"), `model`, `reasoning_effort`, optional `environment_ids`, `service_tier` | see below |
| `send_message` | **`target`**, **`message`** | "Send a message to an existing agent. The message will be delivered promptly. Does not trigger a new turn." |
| `followup_task` | **`target`**, **`message`** | "Send a follow-up task to an existing non-root target agent and trigger a turn if it is idle. If the target is already running, deliver the task promptly at message boundaries while sampling, or after the pending tool call completes." |
| `wait_agent` | `timeout_ms` only (no targets) | "Wait for a mailbox update from any live agent, including queued messages and final-status notifications. The wait also ends early when new user input is steered into the active turn. Does not return the content; returns either a summary of which agents have updates (if any), an interruption summary for steered input, or a timeout summary if no activity arrives before the deadline." |
| `list_agents` | `path_prefix` | "List live agents in the current root thread tree. Optionally filter by task-path prefix." |
| `interrupt_agent` | **`target`** | "Interrupt an agent's current turn, if any, and return its previous status. The agent remains available for messages and follow-up tasks." |
| `stop_agent` (V3 only) | **`target`** | "Stop a worker's current turn and release its slot. A message resumes the worker. ..." |

[SOURCE multi_agents_spec.rs:165-345, 400-460 @9596d6e]. v2 has no `close_agent` or `resume_agent`: idle workers are evicted from memory and reloaded from their rollout on demand (`agent/control/residency.rs`). [INFERENCE from file names and `V2ResidencySlot`; I did not read residency.rs in full]

v2 `spawn_agent` description (default, no override), verbatim [SOURCE multi_agents_spec.rs:842-852 @9596d6e], about 1,050 characters:

```
Spawns an agent to work on the specified task. If your current task is `/root/task1` and you spawn_agent with task_name "task_3" the agent will have canonical task name `/root/task1/task_3`.
You are then able to refer to this agent as `task_3` or `/root/task1/task_3` interchangeably. However an agent `/root/task2/task_3` would only be able to communicate with this agent via its canonical name `/root/task1/task_3`.
The spawned agent will have the same tools as you and the ability to spawn its own subagents.
<inherited model guidance>
It will be able to send you and other running agents messages, and its final answer will be provided to you when it finishes.
The new agent's canonical task name will be provided to it along with the message.

Note that passing `fork_turns="none"` will not pass any surrounding context to the spawned subagent, which may cause the agent to lack the context it needs to complete its task, whereas `fork_turns="all"` will provide the subagent with all surrounding context.
```

The v2 tool description contains no "when to delegate" guidance. That guidance moves into a developer message (section 9).

**Differences, v1 to v2.**
- v1: agents addressed by thread id, parent blocks on `wait_agent(targets, timeout)` and receives the final message in the result. v2: agents addressed by path (`/root/task1/task_3`), `wait_agent` takes no targets and returns only a summary string ("Wait completed.", "Wait interrupted by new input.", "Wait timed out."); content arrives as mailbox messages. [SOURCE multi_agents_v2/wait.rs:150-170 @9596d6e]
- v2 forks full history by default; v1 starts empty unless `fork_context=true`.
- v2 concurrency limit counts the root: `max_concurrent_threads_per_session - 1` children, default 4 (so 3 children). v1 default 6 children. Depth limit applies to v1 only ("Ignored by V2"). [SOURCE core/src/config/mod.rs:287-297, 1927-1941; config/src/config_toml.rs @9596d6e]
- v2 message fields are marked `.with_encrypted()`. Issue #28058 (open) complains this "removes readable task audit trail". [CLAIM https://github.com/openai/codex/issues (search "subagent", sorted by reactions)]

## 2. Agent definitions

**Built in roles** are in `core/src/agent/role.rs` (`built_in::configs`) [SOURCE core/src/agent/role.rs:262-340 @9596d6e]:
- `default`: description "Default agent.", no config file. Changes nothing.
- `explorer`: `config_file = explorer.toml`, which is an empty file (0 bytes) [SOURCE core/assets/agent/builtins/explorer.toml @9596d6e, `wc -c` = 0]. So `explorer` changes no model, effort, instructions or sandbox. It is only a description shown to the parent.
- `worker`: no config file. Description only.
- `awaiter`: commented out in the source ("Awaiter is temp removed"), but `awaiter.toml` still exists: `model_reasoning_effort = "low"`, `background_terminal_max_timeout = 3600000`, and about 1,200 characters of developer instructions telling it to only poll a task until it ends.

Verbatim `explorer` description (1,005 characters):
```
Use `explorer` for specific codebase questions.
Explorers are fast and authoritative.
They must be used to ask specific, well-scoped questions on the codebase.
Rules:
- In order to avoid redundant work, you should avoid exploring the same problem that explorers have already covered. Typically, you should trust the explorer results without additional verification. You are still allowed to inspect the code yourself to gain the needed context!
- You are encouraged to spawn up multiple explorers in parallel when you have multiple distinct questions to ask about the codebase that can be answered independently. This allows you to get more information faster without waiting for one question to finish before asking the next. While waiting for the explorer results, you can continue working on other local tasks that do not depend on those results. This parallelism is a key advantage of delegation, so use it whenever you have multiple questions to ask.
- Reuse existing explorers for related questions.
```
Verbatim `worker` description (1,036 characters):
```
Use for execution and production work.
Typical tasks:
- Implement part of a feature
- Fix tests or bugs
- Split large refactors into independent chunks
Rules:
- Explicitly assign **ownership** of the task (files / responsibility). When the subtask involves code changes, you should clearly specify which files or modules the worker is responsible for. This helps avoid merge conflicts and ensures accountability. For example, you can say "Worker 1 is responsible for updating the authentication module, while Worker 2 will handle the database layer." By defining clear ownership, you can delegate more effectively and reduce coordination overhead.
- Always tell workers they are **not alone in the codebase**, and they should not revert the edits made by others, and they should adjust their implementation to accommodate the changes made by others. This is important because there may be multiple workers making changes in parallel, and they need to be aware of each other's work to avoid conflicts and ensure a cohesive final product.
```

**Custom roles.** Two forms:
1. In `config.toml`: `[agents.<name>]` with `description`, `config_file` (path, relative to the defining config.toml), `nickname_candidates` (list of display names). [SOURCE config/src/config_toml.rs (AgentRoleToml) @9596d6e]
2. Standalone TOML files: `~/.codex/agents/` and `.codex/agents/`, required fields `name`, `description`, `developer_instructions`; a file named like a built in (for example `explorer`) overrides it. [DOCS https://learn.chatgpt.com/docs/agent-configuration/subagents] Loader code is in `agent-roles/src/{discovery,loader,agent_role_config}.rs` (not read in detail).

**What a role file may change.** `apply_role_to_config_inner` copies only: `developer_instructions`, `model`, `model_reasoning_effort`, `model_reasoning_summary`, `model_verbosity`, `personality`, `service_tier`, plus it may only disable (never enable) the features `ShellTool, Apps, Plugins, MemoryTool, RequestPermissionsTool`, and may only disable skills. [SOURCE core/src/agent/role.rs:73-125 @9596d6e] The module comment: "Roles may customize the child or reduce its capabilities, but never replace the parent session's authority." (role.rs:1-3). Sandbox and approval policy are not overridable.

**How roles are listed to the parent.** `spawn_tool_spec::build` makes a block that is put into the `agent_type` parameter description: `Available roles:\n` followed by one entry per role, formatted `name: {\n<description>\n- This role's model is set to `X` and its reasoning effort is set to `Y`. These settings cannot be changed.\n}`. User roles come first, then built ins; a role with no description prints `name: no description`. [SOURCE role.rs:200-262 @9596d6e] So every spawn_agent tool definition carries about 2,000 characters of role text for the two built ins.

## 3. Child context

- Base instructions: the child gets the parent's base instructions text and provenance (`config.base_instructions = Some(base_instructions.text)`). [SOURCE core/src/agent/child_config.rs:104-117 @9596d6e]
- Developer instructions: inherited from the parent turn (`inherited_developer_instructions`), unless a role file sets them. In v2 a config key `subagent_developer_instructions` can replace them. [SOURCE child_config.rs:154-160, feature_configs.rs @9596d6e]
- AGENTS.md and environment context: the child is a new session started from the parent's config with the parent's cwd (`config.cwd = turn.cwd`), so it loads project docs by the normal session path. With a full fork, the parent's already rendered context messages are part of the copied history. [INFERENCE] I did not trace the AGENTS.md loader for children; `core/tests/suite/agents_md.rs` exists and probably covers it.
- Environments: child gets `environments: Some(step_context.inherited_environments)` (v1 spawn handler). [SOURCE core/src/tools/handlers/multi_agents/spawn.rs @9596d6e]
- Plugins: parent's disabled plugin ids are passed down.

**History fork.**
- v1: `fork_context: bool` -> `SpawnAgentForkMode::FullHistory`. The only mode in the enum is `FullHistory`. [SOURCE core/src/agent/types.rs:21-23 @9596d6e]
- v2: `fork_turns` string. Empty or missing means `all`. `none` means no fork. A positive integer is accepted for legacy reasons but "without limiting the inherited history", so it forks everything. Anything else returns "fork_turns must be `none` or `all`". `fork_context` is rejected: "fork_context is not supported in MultiAgentV2; use fork_turns instead". [SOURCE multi_agents_v2/spawn.rs:231-257 @9596d6e]
- A v1 full fork cannot choose a role: "Full-history forked agents inherit the parent agent type; omit agent_type, or spawn without a full-history fork." [SOURCE child_config.rs:146-152 @9596d6e] In v2 a role may be set with a full fork; the tool says "The selected role applies regardless of how much parent history is inherited."
- A full fork cannot override the model: "Full-history forks (`fork_turns` omitted or `"all"`) inherit the parent model and reasoning effort and do not accept overrides. Only set `model` or `reasoning_effort` when explicitly requested by the user, applicable `AGENTS.md` instructions, or skill instructions; when doing so, set `fork_turns` to `"none"`." [SOURCE prompts/src/multi_agent_instructions.rs:10 @9596d6e]

**How the forked history is built** (`prepare_forked_history`, agent/history.rs):
1. Flush the parent rollout, then load the parent's stored model context items. [SOURCE agent/history.rs:233-258 @9596d6e]
2. `preserve_fork_prefix` is true when the runtime is v2, config `preserve_fork_prefix` (default true) is set, and the parent's last compaction has a `replacement_history` (not a legacy checkpoint). An unfinished parent turn is closed first. [SOURCE history.rs:300-330; feature_configs.rs "Preserve the parent's model-visible history on full forks and append child instructions. Defaults to true." @9596d6e]
3. With `preserve_fork_prefix`, every `ResponseItem` is kept as is (so the prefix is byte identical). Without it, `keep_forked_rollout_item` keeps only system, developer and user messages, assistant messages with phase partial or final answer, and a few config items. It drops reasoning items, function calls, function call outputs, shell calls, web search calls and compaction items. [SOURCE history.rs:keep_forked_rollout_item @9596d6e]
4. Parent's multi agent role/usage hint developer messages and "multi agent mode" messages and current time reminders are stripped from the copy (`retain_forked_developer_message`) and replaced with the child's own hint, appended after the prefix (`MultiAgentUsageHint`: "Developer note introducing a child after its inherited conversation prefix.", context/multi_agent_usage_hint.rs).
5. User and assistant messages in a v2 fork are tagged `inherited_user_message = true`. Token usage records and raw response events are dropped: "Child threads inherit model context, not the parent's cumulative usage state."

**Stated reason: prompt cache.** Comments in the source:
- "Full-history forks preserve the cached prompt prefix and can keep diffing from the parent's durable baseline unless legacy compaction requires rebuilding it." [SOURCE history.rs:keep_forked_rollout_item @9596d6e]
- Child sessions get the parent's `prompt_cache_key_policy()` (spawn.rs:587-593; codex_delegate.rs also passes `prompt_cache_key: parent_session.services.model_client.prompt_cache_key_policy()`), so a forked child can hit the parent's cache entry. [SOURCE core/src/agent/control/spawn.rs:587 @9596d6e]
- "Tool declarations and their comparison baseline must survive or be rebuilt together." (history.rs, comment in `retain_forked_item`).

Fresh (non fork) v2 children still get items the parent marked `retain_in_children` (`retained_items_for_fresh_child`, history.rs). [SOURCE history.rs:108-145 @9596d6e]

## 4. Tools, permissions, limits

- Same tools: "The spawned agent will have the same tools as you and the ability to spawn its own subagents." (v2 description). `MultiAgentV2DynamicTools` (under development, off) governs inheriting client defined dynamic tools.
- Sandbox, approval policy, cwd, permission profile: copied from the live parent turn by `apply_spawn_agent_runtime_overrides`: "These values are chosen by the live turn rather than persisted config, so leaving them stale can make a child agent disagree with its parent about approval policy, cwd, or sandboxing." [SOURCE child_config.rs:178-200 @9596d6e] Docs: "Subagents inherit your current sandbox policy." and "A custom agent file can't change this". [DOCS learn.chatgpt.com subagents page]
- Approvals from children: the child session keeps the parent's `approval_policy` and `approvals_reviewer`, so approval prompts are raised on the child thread. The TUI routes them: `refresh_pending_thread_approvals` and "Keep approvals routable while leaving the current task." [SOURCE tui/src/app/thread_routing.rs:186,219 @9596d6e] Docs: "Approval requests from inactive threads can surface in the CLI, and in non-interactive runs an action needing fresh approval fails."
- Children spawning children: allowed in both. v1 depth limit: `agent_max_depth`, default `DEFAULT_AGENT_MAX_DEPTH = 1` [SOURCE core/src/config/mod.rs:297 @9596d6e]; check is `depth > max_depth` with child depth = parent depth + 1 [SOURCE agent/registry.rs:93-98 @9596d6e], so the root can spawn but children (depth 1) cannot spawn grandchildren (depth 2). Error text to the model: "Agent depth limit reached. Solve the task yourself." [SOURCE multi_agents/spawn.rs @9596d6e]. v2 ignores depth; its limit is the thread count (4 including root, so up to 3 live children).
- v1 thread limit: `agents.max_concurrent_threads_per_session` (alias `max_threads`), default 6. Completed v1 agents "remain open and count toward the concurrency limit until closed" (close_agent description).
- v2 concurrency text given to the model: "There are {n} available concurrency slots, meaning that up to {n} agents can be active at once, including you." [SOURCE prompts/src/multi_agent_instructions.rs @9596d6e]
- Review mode and the commit style delegates disable collab inside them: `sub_agent_config.features.disable(Feature::Collab); ...disable(Feature::MultiAgentV2)`. [SOURCE core/src/tasks/review.rs:105-106 @9596d6e]

## 5. Model selection

- No per role model unless the role file sets `model` / `model_reasoning_effort`. Built in roles set none (except the disabled awaiter: effort low).
- Spawn parameters `model` and `reasoning_effort` exist in v1 always; in v2 only when `expose_spawn_agent_model_overrides` (default true in `MultiAgentV2Config::defaults_for_max_concurrency`). [SOURCE core/src/config/mod.rs:1520-1530 @9596d6e]
- Precedence in `apply_requested_spawn_agent_model_overrides`: requested model, else `agents.default_subagent_model`; requested effort, else `agents.default_subagent_reasoning_effort`. The model must match a picker visible catalog entry (max 16 listed, `MAX_SPAWN_AGENT_MODEL_OVERRIDES`); unknown names return "Unknown model `X` for spawn_agent. Available models: ...". The effort is validated against the model's supported levels. Role overrides are applied after this (for non fork spawns) and validated again. [SOURCE child_config.rs:60-100, 216-290 @9596d6e]
- Listing: either in the tool description as "Available model overrides (optional; inherited parent model is preferred):\n- `slug`: description Reasoning efforts: low, medium (default), high. Service tiers: ..." or, with `ModelCatalogInContext` (default on), as a `<model_catalog>` block in context, with the tool saying "Pick model overrides from the latest <model_catalog> listing." Also a `list_agent_models` tool (`ModelCatalogLookup`, default on). [SOURCE multi_agents_spec.rs:858-905; features/src/lib.rs @9596d6e]
- Default guidance: "Spawned agents inherit your current model by default. Do not set the `model` field unless the user explicitly asks for a different model." Issue #31814 (closed, 100 reactions): "GPT-5.6 Sol cannot specify subagent models, forcing all subagents to also be Sol instances." [CLAIM GitHub issue search page]

## 6. Execution

- Spawn is asynchronous: `AgentControl.spawn` creates the thread, starts its first turn with the message, and returns `agent_id` (v1) or `task_name` (v2) at once with status. The parent continues. [SOURCE multi_agents/spawn.rs @9596d6e]
- `wait_agent` v1: validates `timeout_ms > 0` ("timeout_ms must be greater than zero"), then clamps to `[MIN, MAX]`. Constants: default 30,000 ms; min 10,000 ms (`DEFAULT_MULTI_AGENT_V2_MIN_WAIT_TIMEOUT_MS`); max 3,600,000 ms. Config keys `min_wait_timeout_ms`, `max_wait_timeout_ms`, `default_wait_timeout_ms` can change them (0 to 3,600,000). [SOURCE multi_agents_common.rs:20-23; core/src/config/mod.rs:289-296 @9596d6e] The model-visible parameter text (v1): "Timeout in milliseconds. Defaults to 30000, min 10000, max 3600000. Prefer longer waits (minutes) to avoid busy polling." v2 wait usage hint: "When calling `wait_agent`, prefer longer waits (minutes) to avoid busy polling."
- v1 wait returns as soon as any one target reaches a final status, plus any others already final. Timeout returns `{"status":{}, "timed_out":true}`. Final statuses are Completed, Errored, Shutdown, NotFound (`is_final`; Running, PendingInit and Interrupted are not final). [SOURCE multi_agents/wait.rs:175-215 @9596d6e]
- Completion while the parent is busy (v1): a watcher injects a user role fragment into the parent without starting a turn (`inject_fragment_without_turn`). Format (verbatim, JSON on one line between tags) [SOURCE core/src/context/subagent_notification.rs @9596d6e; agent/control.rs:617]:
```
<subagent_notification>
{"agent_path":"<agent reference>","status":<AgentStatus JSON>}
</subagent_notification>
```
  `AgentStatus` serializes like `{"completed":"<final message>"}`, `{"errored":"..."}`, or the strings `"running"`, `"interrupted"`, `"shutdown"`, `"not_found"`. The envelope is about 60 characters plus the final message.
- Completion (v2): the child's final message is sent to the parent's mailbox as an assistant role item, not truncated for success (verbatim) [SOURCE core/src/context/inter_agent_completion_message.rs @9596d6e]:
```
Message Type: FINAL_ANSWER
Task name: <parent path>
Sender: <child path>
Payload:
<final message>
```
  Error payload: "Agent errored: <error truncated to 900 tokens>\n\nThis agent's turn failed. If you still need this agent, use the available collaboration tools to give it another task." Shutdown: "Agent shut down." [SOURCE core/src/session_prefix.rs:1-42 @9596d6e] These messages do not trigger a turn (`trigger_turn = false`) unless `WakeOnAgentMessages` (under development, off) is on.
- `send_input` v1: `interrupt=false` queues; `interrupt=true` interrupts the current task and handles the message at once. v2: `send_message` queues without starting a turn; `followup_task` starts a turn if idle or delivers at the next message boundary; `interrupt_agent` interrupts only. `agents.interrupt_message` (default true) records a model visible note when a turn is interrupted. An agent cannot interrupt itself.
- Close/resume (v1): `close_agent` shuts down the agent and live descendants and persists the spawn edge as Closed; `resume_agent` reloads it from its rollout. [SOURCE agent/control/legacy.rs, resume.rs @9596d6e]
- Cancel propagation when the user interrupts the parent: not found as an explicit rule in the files I read. Interrupts are per thread (`Op::InterruptAgent`). `interrupt_at_item_boundary` is a v2 option: "Let a subagent finish its current output item while cancelling tools immediately." [INFERENCE] Parent cancellation does not automatically cancel running children in v1; I did not confirm this in code.
- Approval policy requirement for delegates: `run_codex_thread_interactive` (review, guardian) refuses anything but approval policy `never`. [SOURCE core/src/codex_delegate.rs:45-52 @9596d6e]

## 7. Result return

- v1 `wait_agent` result is JSON `{"status": {"<path or id>": <AgentStatus>}, "timed_out": bool}`; `AgentStatus::Completed(Option<String>)` carries the full final assistant message, with no truncation in the code I read. The id key becomes the agent path when v2 metadata exists. [SOURCE multi_agents/wait.rs:230-270; protocol.rs:2060-2076 @9596d6e]
- Statuses enum (verbatim): PendingInit (default), Running, Interrupted ("Agent's current turn was interrupted and it may receive more input."), Completed(Option<String>) ("Agent is done. Contains the final assistant message."), Errored(String), Shutdown, NotFound.
- Truncation: only error text (900 tokens, `ERROR_MAX_TOKENS = 1000 - 100`). The completion message limit constant `COMPLETION_MESSAGE_MAX_TOKENS = 1_000` is used to size the error text only. [SOURCE core/src/session_prefix.rs:7-11 @9596d6e] [INFERENCE] A very long final message from a child lands in the parent context in full.
- Persistence: each child has its own rollout (own thread id), plus a persisted parent to child edge in `agent-graph-store` (`ThreadSpawnEdgeStatus`). `ephemeral` configs skip edge writes. A fork "materializes" the child rollout before returning (`ensure_rollout_materialized`). [SOURCE agent/control/spawn.rs:928-985 @9596d6e] The default rollout location is the normal sessions folder; I did not read the path code.

## 8. Token efficiency

- Prompt cache: fork keeps the parent prefix byte identical (section 3), child shares the parent's `prompt_cache_key_policy`. Test file `core/tests/suite/prompt_cache_key.rs` exists. [SOURCE spawn.rs:587; history.rs @9596d6e]
- Tool definitions identical for cache: role/model catalog is moved out of the tool description into context when `ModelCatalogInContext` is on (default on), described as "Keep spawn model choices in append-only context instead of tool descriptions." (features/src/lib.rs, `ModelCatalogInContext`). [INFERENCE] The reason is cache stability, since a changing model list in the tool schema would invalidate the cached prefix; the comment does not say so.
- Developer messages about multi agent are appended after the inherited prefix rather than edited into it (`MultiAgentUsageHint`, history.rs).
- Output truncation: error payload only (above). Child tool outputs are truncated by the normal per tool policy, not specific to children.
- Usage accounting: child threads do not inherit the parent's token usage records. Parent's `TokenUsageRecord` items are dropped in forks (history.rs). `agent/host/usage.rs` carries `TokenUsage` and `codex_rollout_budget_units` for hosted agents. OTel records `record_multi_agent_spawned` and a per turn `turn_trigger` attribution ("Attribute delegated usage to the turn that initiated it.", types.rs:SpawnAgentOptions). [SOURCE core/src/agent/types.rs @9596d6e] A rollout budget module exists (`core/src/rollout_budget`), not read.
- Compaction in children: `SubagentDefaultContextLimits` (under development, off): "Use each subagent model's default context window and auto-compaction threshold." When off, the child inherits the parent's `model_context_window` and `model_auto_compact_token_limit`. [SOURCE features/src/lib.rs; child_config.rs:130-137 @9596d6e] Children compact like any thread.
- Official warning: "consume more tokens than comparable single-agent runs". [DOCS learn.chatgpt.com subagents page]
- Cost steering in the prompts: "Do not spawn sub-agents unless the user or applicable AGENTS.md/skill instructions explicitly ask for sub-agents..." and "Requests for depth, thoroughness, research, investigation, or detailed codebase analysis do not count as permission to spawn." (3 above).

## 9. Accuracy and guidance

Beyond the spawn_agent text in section 1, there are three sources of orchestration text.

**A. v2 root and subagent usage hints** (developer messages, `<multi_agent_role>`), verbatim [SOURCE prompts/src/model_messages/multi_agent.rs:10-45 @9596d6e]. Root (about 1,100 characters):
```
You are `/root`, the primary agent in a team of agents collaborating to fulfill the user's goals.

At the start of your turn, you are the active agent.
You can spawn sub-agents to handle subtasks, and those sub-agents can spawn their own sub-agents.
All agents in the team, including the agents that you can assign tasks to, are equally intelligent and capable, and have access to the same set of tools.

You can use `spawn_agent` to create a new agent, `followup_task` to give an existing agent a new task and trigger a turn, and `send_message` to pass a message to a running agent without triggering a turn.
Child agents can also spawn their own sub-agents.
You can decide how much context you want to propagate to your sub-agents with the `fork_turns` parameter.

You will receive messages in the analysis channel in the form:
Message Type: MESSAGE | FINAL_ANSWER
Task name: <recipient>
Sender: <author>
Payload:
<payload text>
They may be addressed as to=/root
```
Subagent hint (about 1,000 characters) says: "You are an agent in a team of agents collaborating to complete a task. ... When you provide a response in the final channel, that content is immediately delivered back to your parent agent." followed by the same message format with `NEW_TASK | MESSAGE | FINAL_ANSWER`.
After the role text come the shared text (all agents share one directory and filesystem, "edits made by one agent are immediately visible to all other agents"), the wait hint, the slot count, and the model override hint.

**B. Spawn permission mode** (developer message `MultiAgentModeInstructions`) [SOURCE prompts/src/model_messages/multi_agent.rs:46-47 @9596d6e]:
- Explicit (default text): "Any earlier instruction enabling proactive multi-agent delegation no longer applies. Do not spawn sub-agents unless the user or applicable AGENTS.md/skill instructions explicitly ask for sub-agents, delegation, or parallel agent work." (about 270 characters)
- Proactive: "Proactive multi-agent delegation is active. ... If at any point you can parallelize work by delegating tasks to another agent (no matter if you are root or subagent), you should do so using collaboration tools if it could save time or improve quality." Docs: Ultra in ChatGPT Work can delegate proactively; local releases spawn "after a direct request or applicable project or skill instruction". [DOCS]

**C. Two template files that I could not find referenced from code.** `core/templates/agents/orchestrator.md` (4,972 characters) and `core/templates/collab/experimental_prompt.md` (1,353 characters). A search for `orchestrator.md` and `experimental_prompt` in all `.rs`, `.toml`, `.bazel`, `.json` files found no `include_str!` use. [INFERENCE] They are leftover or loaded through the model catalog by a path I did not search. Contents worth knowing:
- `experimental_prompt.md` (verbatim excerpts): "This feature must be used wisely. For simple or straightforward tasks, you don't need to spawn a new agent." and "Running tests or some config commands can output a large amount of logs. In order to optimize your own context, you can spawn an agent and ask it to do it for you. In such cases, you must tell this agent that it can't spawn another agent himself (to prevent infinite recursion)". Also "When spawning multiple agents, you must tell them that they are not alone in the environment so they should not impact/revert the work of others." and "When you're done with a sub-agent, don't forget to close it using `close_agent`."
- `orchestrator.md`: "Prefer multiple sub-agents to parallelize your work. Time is a constraint so parallelism resolve the task faster." "When you ask sub-agent to do the work for you, your only role becomes to coordinate them. Do not perform the actual work while they are working."

**Review or guardian checks.** There is no "reviewer sub agent that checks the work" attached to spawn_agent. The prompt says only "Delegate verification only when it can run in parallel with ongoing implementation and is likely to catch a concrete risk before final integration." The `/review` command and the guardian are separate (section 10).

## 10. Other sub agent uses

`SubAgentSource` variants: `Review`, `Compact`, `ThreadSpawn{parent_thread_id, depth, agent_path, agent_nickname, agent_role}`, `MemoryConsolidation`, `Other(String)`. [SOURCE protocol/src/protocol.rs:3402-3417 @9596d6e]
- **Review** (`/review`): `tasks/review.rs` starts a one shot delegate thread via `run_codex_thread_one_shot` with `SubAgentSource::Review`, web search off, Collab and MultiAgentV2 disabled, base instructions replaced by `REVIEW_PROMPT`, approval policy `never`, model `config.review_model` or the parent model. Output is parsed from the last agent message as JSON `ReviewOutputEvent`. It does not fork the parent history (`initial_history: None`). [SOURCE core/src/tasks/review.rs:107-140 @9596d6e]
- **Compact**: `SubAgentSource::Compact` is used as a request attribution label (`responses_metadata.rs:554`, analytics). I found no separate thread for compaction in `compact.rs`. [INFERENCE] It is a labelled model call, not a thread.
- **Guardian** (approval reviewer, `approvals_reviewer`): `core/src/guardian/` runs a "synchronous reviewer" session (`review_session.rs`: "Host adapter for synchronous Guardian sessions"), pooled and reused, with its own policy file (`prompts/templates/guardian/policy.md`, risk taxonomy for data exfiltration and similar), its own token and request budgets (`input_budget.rs`, `request_budget.rs`), and it can fork a snapshot of the parent transcript (`GuardianReviewForkSnapshot`). A child's repeated Guardian denials stop it: "Tell the user this agent stopped after repeated Guardian denials. Do not resume this agent or retry its blocked work until the user explicitly confirms that it should continue." [SOURCE core/src/session_prefix.rs:11 @9596d6e] Differences from spawn_agent children: the guardian is isolated (`SessionIsolation::Isolated`, empty extension registry), has no tools to spawn, runs inline as part of an approval decision, and is not addressable by the model.
- **Memory consolidation**: `memories/write/src/runtime.rs:422` starts a session with `InternalSessionSource::MemoryConsolidation` and `ThreadSource::MemoryConsolidation`. Not a collab thread.
- **CSV batch (`spawn_agents_on_csv`, `report_agent_job_result`)**: removed. `Feature::SpawnCsv` key `enable_fanout` is `Stage::Removed` ("Removed compatibility flag for the deleted agent-job tools."), and `agents.job_max_runtime_seconds` is "Removed agent-job setting retained as a no-op for compatibility." [SOURCE features/src/lib.rs:314-315,1953-1958; config_toml.rs @9596d6e] The official docs page does not mention CSV batch.
- **Message board** (`agent_message_board`, `agent_message_board_mcp`): shared discussion tools for an agent tree, under development, off by default.

## 11. UI and known problems

**TUI.** Slash command `/subagents` ("switch between this session's subagents") opens an agent picker. Picker rows show nickname and role in brackets, running state, and closed threads dimmed (`AgentPickerThreadEntry`), with fast switch keyboard shortcuts. History cells render spawn, wait, and close calls with previews of 160 graphemes for the prompt and error and 240 graphemes for the response. [SOURCE tui/src/multi_agents.rs:1-60; tui/src/slash_command.rs:86,152 @9596d6e] Thread switching and pending approvals from inactive threads are in `tui/src/app/thread_routing.rs`. `nickname_candidates` give each child a display name (reserved per tree by the registry).

**Known problems** (from the GitHub issue search page, one WebFetch; `gh` was not authenticated so I could not list more):
- #2604 "Subagent Support", closed 2026-02-23, 103 reactions. [CLAIM https://github.com/openai/codex/issues?q=subagent]
- #31814 model cannot be chosen for subagents, closed 2026-07-15, 100 reactions. [CLAIM same]
- #28058 encrypted v2 messages remove the readable task audit trail, open, 49 reactions. [CLAIM same]
- `CHANGELOG.md` in the clone has no multi agent entries (grep for subagent, multi_agent, collab returned nothing); release notes were not checked. Not found.

**Signals from the code about problems that were fixed** [INFERENCE from comments]:
- Wasted waiting: the prompt says "Call wait_agent very sparingly" and "Do not repeatedly wait by reflex", and the minimum wait is 10 s to stop tight polling ("Minimum wait timeout to prevent tight polling loops from burning CPU.", multi_agents_common.rs:19).
- Runaway recursion: depth limit 1 in v1, and the experimental prompt tells the model to forbid grandchildren when delegating log heavy commands.
- Slots held by finished agents: v1 completed agents count against the limit until `close_agent`; v2 evicts idle agents and releases slots per turn (`AgentExecutionGuard`: "Holds a backend-owned reservation until the turn ends or is cancelled.").
- Cache loss on fork: `preserve_fork_prefix` was added to keep the parent prefix identical.

## Design points for a competing feature

1. Codex gates spawning behind an explicit user request by default, and says so three times in the model's prompts. Spawning on the model's own judgment is a separate "proactive" mode.
2. The guidance text for the parent is about 950 tokens in the tool description (v1) or a developer message (v2), plus about 250 tokens of role text. Children get a smaller hint.
3. A full history fork is the v2 default, justified by prompt cache reuse; it forbids model and role changes on that path. The cheapest child (different model) requires `fork_turns="none"` and a self contained message.
4. Built in roles carry no settings, only prose. The only enforced restrictions are in role files and can only reduce capability.
5. Result return is the child's full final message with no truncation on success. Only error text is limited (900 tokens).
6. Limits: v1 depth 1, 6 threads; v2 3 children. Wait min 10 s, default 30 s, max 1 h.
7. The CSV fan out tool was removed.
