# Hermes Agent (Nous Research): sub agents and delegation

Commit read: `590fc10d93aba482329c2ba1905e2b7f6f4b300c` (shallow clone of github.com/NousResearch/hermes-agent, HEAD dated 2026-12-13). Written 2026-12-13. Source paths below are relative to the repository root. All `@commit` tags mean this hash. Character counts are given so you can divide by 4 for tokens.

Scope note: this is a large, fast moving Python codebase (about 31,000 files). The delegation code is NOT in `tools/delegate_tool.py`, which no longer exists. The tool schema is `tools/delegate_task_tool.py`, validation is `tools/delegate_tool_tasks.py`, and the runtime is the package `agent/subagents/` (spawn.py, child_run.py, batch.py, results.py, config.py, toolsets.py, progress.py, background.py, continuation.py, resumable.py). `toolsets.py` at the root is a 34 line stub, the real one is `tools/toolsets.py`. `website/docs` does not exist, the docs are `apps/docs/content/en/user-guide/features/delegation.md` and `code-execution.md`. The old `mixture_of_agents` tool no longer exists (see section 9).

## 0. Which "Hermes"

[CLAIM web search, github.com/NousResearch/hermes-agent and a Hugging Face mirror] "Hermes Agent" is Nous Research's MIT licensed, self improving agent with a CLI, a messaging gateway (Telegram, Discord, Slack and others), and a batch/RL environment use. The search returned only forks and mirrors of that project (for example UfukNode/hermes-agent, wellux/hermes, cardsorting/diet-hermes). I found no unrelated agent harness named Hermes from another developer. One search result mentioned a "lightning-agent" repository under the NousResearch organization with near identical docs. I did not check it. [INFERENCE] Other things called Hermes that someone could mean: the Hermes 2/3/4 model family from Nous Research (models, not a harness), the Hermes function calling prompt format those models use, and the Hermes JavaScript engine in React Native. None of these is an agent harness. The sub agent design below is only for the harness.

## 1. Invocation: the `delegate_task` tool

Registered with toolset `delegation` [SOURCE tools/delegate_task_tool.py:271-287 @590fc10]. The schema is rebuilt on every tool definition pass so the text reflects the user's configured limits [SOURCE tools/delegate_task_tool.py:88-117].

### Parameters the model sees [SOURCE tools/delegate_task_tool.py:122-206]

| Parameter | Type | Description text (verbatim) |
|---|---|---|
| `tasks` | array, minItems 1, `maxItems` = `max_concurrent_children` (default 10) | "One entry per subagent; several run in parallel. The user sets the entry limit with delegation.max_concurrent_children. Required when spawning." |
| `tasks[].goal` (required) | string | "What this subagent should accomplish. Be specific and self-contained." |
| `tasks[].context` | string | "Background THIS child needs: file paths, error messages, constraints. Each child sees only its own context — repeat shared background in every task that needs it." |
| `tasks[].output_schema` | object | "JSON Schema this child's final answer must validate against (told to the child up front; parent validates with one bounded correction retry; result gains schema_valid, plus schema_errors on failure — the child's raw text is still returned as summary, never discarded). Keep it forgiving — require only fields you will read." |
| `tasks[].images` | array of string, max 8 | "Images this child must SEE: local file paths or http(s) URLs ..." |
| `tasks[].group` | string, only present when `delegation.independent_completions` is true (and then required) | "Result-delivery bucket. Tasks sharing a group return together in ONE message once all of them finish; a task with its own group returns alone when it finishes. Does not order execution; if B needs A's output, dispatch B after A returns." |
| `action` | enum `spawn` (default), `list`, `steer`, `stop`, `continue` | live control of running or finished children |
| `subagent_id` | string | required for steer, stop, continue |
| `message` | string | steer: "the course correction, delivered to the child as a user message after its current tool calls"; continue: the child's next instruction |

The five parameter descriptions without `group` and `images` total 1,672 characters across all eight parameter descriptions (my count of the strings in the source).

What is NOT in the model facing schema, and why the question list does not match:
- `toolsets`: no model facing parameter. "Nested delegation is granted by depth/role in _build_child_agent, never by the model naming toolsets (there is no model-facing toolsets argument)." [SOURCE agent/subagents/spawn.py:99-100]. Children inherit the parent's toolsets [DOCS apps/docs/.../delegation.md "Inherited Tool Access"].
- `max_iterations`: accepted by the handler but ignored. "Caller-supplied max_iterations is ignored: the config value is authoritative" [SOURCE agent/subagents/spawn.py:658-663]. Config only: `delegation.max_iterations`.
- `role`: legacy, ignored. Role is derived from depth [SOURCE spawn.py:246-250, 226-227].
- Single task form: the old top level `goal`/`context`/`output_schema`/`images` are still accepted and wrapped into a one entry batch, but are deliberately unadvertised "(old transcripts only); do not re-add" [SOURCE tools/delegate_task_tool.py:134-137, 285-286]. The advertised single task form is a one entry `tasks` array.
- `background`: deprecated and ignored. Top level delegations always run in the background where the session can receive a later message [SOURCE delegate_task_tool.py:184-185, 254-260].
- Model or provider per task: not in the default schema. The docs say "with the default strategy `delegate_task` has no per-task model parameter, so every child in a batch runs on the configured delegation model" [DOCS delegation.md "Model Override"]. A delegation provider plugin (`delegation.backend: model_map` or `profile_routes`, from the separate `advanced-delegation` plugin) adds per task parameters to the schema, and only route names and one line descriptions reach the model [SOURCE plugin-catalog/advanced-delegation.yaml; agent/subagents/routes.py:1-80]. Open PR #167821 proposes a model/provider/reasoning effort pick per subagent [CLAIM api.github.com search, state open 2026-12-11].
- ACP options (`acp_command`, `acp_args`): trusted config only. The handler strips them from model supplied tasks [SOURCE delegate_task_tool.py:262-268]. A pinned command must exist on PATH or the spawn fails [SOURCE agent/subagents/config.py:377-382, 454-461].

Input validation [SOURCE tools/delegate_tool_tasks.py:36-65]: rejects placeholder goals ("todo", "task 3"), unexpanded template markers like `<feature_name>`, and for batches of 2 or more, goals shorter than 10 characters. Identical goals are allowed on purpose (best of N). More tasks than `max_concurrent_children` returns an error telling the model to split the call. `run_agent.py` also truncates excess `delegate_task` tool calls in one turn to `max_concurrent_children` [SOURCE run_agent.py:1243-1260].

### Verbatim tool description (default config: flat, joined delivery variant text)

[SOURCE tools/delegate_task_tool.py:46-86, built by `_build_top_level_description`, lines 20-42 @590fc10]. With `max_spawn_depth` 1 and `independent_completions` false, the description is 2,019 characters (my count, assembled from the source strings):

```
Spawn isolated subagents. Each gets its own conversation, terminal session, and toolset, and only its final summary returns to you.

Sessions without a later-result consumer (including one-shot CLI and cron) join parallel children and return results in this tool call. Otherwise runs in the background: dispatch returns live transcript paths and results re-enter as a new message when subagents finish (one message per call). Background results are delivered only BETWEEN your turns: finish whatever does not depend on them, then give a one-line status and END YOUR TURN. Never wait or poll on transcripts, artifact files, or CI for a child.

USE FOR: reasoning-heavy subtasks, work that would flood your context, or independent parallel workstreams.
DO NOT USE FOR (use these instead):
- Mechanical multi-step work with no reasoning needed -> execute_code
- A single tool call -> call the tool directly
- Tasks needing user interaction -> subagents cannot ask questions
- Durable work that must survive this session -> cronjob or terminal(background=True, notify=True, persist_on_release=True); /stop, /new, or process exit halts running subagents (whole tree); each returns an 'interrupted' completion with partial output.

RULES:
- Children know nothing of this conversation: pass everything needed via 'context', including any required output language, tone, or style (e.g. "respond in Chinese").
- Child summaries are SELF-REPORTS, not verified facts: a child claiming "uploaded successfully" or "file written" may be wrong. For external side effects (uploads, remote writes, publishing), require a verifiable handle (URL, ID, absolute path) and verify it yourself before telling the user the operation succeeded.
- Children cannot close tracked work: a child asked to close it returns findings instead; the parent applies the transition.
- Children cannot call delegate_task, clarify, memory, or cronjob.
- Children inherit the parent model unless pinned via delegation.provider / delegation.model in config.yaml.
```

Variants [SOURCE delegate_task_tool.py:29-36, 44-61, 212-227]:
- With `max_spawn_depth` of 2 or more and the orchestrator kill switch on, the line "Children cannot call delegate_task, ..." becomes two lines: "Children cannot call clarify, memory, or cronjob." and "Children can themselves delegate while depth remains (max_spawn_depth=N); the runtime derives this from depth automatically."
- With `independent_completions` on, "(one message per call)" becomes ", one message per `group`. Choose at dispatch: if you will respond only once ALL tasks are done, give every task the same `group`; give a task its own `group` only when you will act on its result the moment it lands, because each separate result re-enters alone and costs a turn".
- One shot sessions and inline gateway sessions get a 1,583 character variant: the delivery paragraph is replaced by "Parallel children are joined and their results return in this tool call." and the `action`, `subagent_id`, `message` and `group` parameters are removed.

Total schema cost to the parent: about 2,019 characters of description plus about 1,672 of parameter descriptions plus JSON structure, roughly 4,500 to 5,000 characters, so about 1,100 to 1,250 tokens [INFERENCE from the counts].

## 2. Agent definitions

Only ad hoc children. There are no named agent types, no agent files and no per type tool lists in the default configuration [SOURCE agent/subagents/spawn.py:203-400; DOCS delegation.md]. Variation comes from three places:
- Role, derived from depth: `leaf` or `orchestrator` [SOURCE spawn.py:246-250]. Orchestrator = `kill switch on AND child_depth < max_spawn_depth`. An orchestrator gets the `delegation` toolset back and an extra prompt block.
- Optional plugin routes: `profile_routes` runs a child as one of the user's Hermes profiles (that profile's model, credentials, SOUL.md, skills, terminal policy) [SOURCE plugin-catalog/advanced-delegation.yaml]. Open PR #165088 "route subagents through named profiles (delegate_task profile=...)" and closed issue #9459 "agent profiles for delegate_task" show the maintainers consider named profiles a wanted extension, not core [CLAIM api.github.com search].
- `/review` and similar internal callers pass their own credentials config [SOURCE spawn.py:564-575].

### Child system prompt

The child is built with `ephemeral_system_prompt=child_prompt`, `skip_context_files=True`, `skip_memory=True` (unless a compression checkpoint gate needs it), `clarify_callback=None`, `platform="subagent"`, `side_agent=True`, and a fresh iteration budget [SOURCE spawn.py:313-331]. The ephemeral prompt is appended to the normal Hermes system prompt at API call time: `effective_system = (effective_system + "\n\n" + agent.ephemeral_system_prompt)` [SOURCE agent/chat_completion_helpers.py:2079-2080; agent/conversation_loop.py:1262]. [INFERENCE] So a child still gets the full Hermes identity and tool guidance text (`DEFAULT_AGENT_IDENTITY` in agent/prompt_builder.py:163) with the focused block added. The eval README measured a first call of about 7,600 prompt tokens in a fresh home with no skills ("the prompt is about half the size of a real install's") [SOURCE evals/sibling_prompt_cache/README.md].

The block is built by `_build_child_system_prompt` [SOURCE agent/subagents/progress.py:141-213 @590fc10]. For a leaf with no workspace path it is 791 characters (my count):

```
You are a focused subagent working on a specific delegated task.

Complete this task using the tools available to you. When finished, provide a clear, concise summary of:
- What you did
- What you found or accomplished
- Any files you created or modified
- Any issues encountered

Important workspace rule: Never assume a repository lives at /workspace/... or any other container-style path unless the task/context explicitly gives that path. If no exact local path is provided, discover it first before issuing git/workdir-specific commands.

Keep your final summary tight: lead with outcomes, prefer bullet points over paragraphs, and don't replay your whole process. Your response is returned to the parent agent as a summary, and overlong summaries crowd out the parent's context window.
```

Optional parts, inserted before the completion text [SOURCE progress.py:186-205]:
- If the parent has a resolved absolute workspace directory: `WORKSPACE PATH:\n<path>\nUse this exact path for local repository/workdir operations unless the task explicitly says otherwise.`
- Then the project context files for that directory (AGENTS.md, CLAUDE.md, `.hermes.md`, `.cursorrules`, SOUL.md excluded), introduced by "The workspace's project context files are reproduced below. Their conventions and invariants are binding for your work in this workspace." Each file is capped at `context_file_max_chars`, or 20,000 characters when unset [DOCS delegation.md "How Subagent Context Works"].

Orchestrator addition, 758 characters plus a depth note [SOURCE progress.py:155-175, 206-212]:

```
## Subagent Spawning (Orchestrator Role)
You have access to the `delegate_task` tool and CAN spawn your own subagents to parallelize independent work.

WHEN to delegate:
- The goal decomposes into 2+ independent subtasks that can run in parallel (e.g. research A and B simultaneously).
- A subtask is reasoning-heavy and would flood your context with intermediate data.

WHEN NOT to delegate:
- Single-step mechanical work — do it directly.
- Trivial tasks you can execute in one or two tool calls.
- Re-delegating your entire assigned goal to one worker (that's just pass-through with no value added).

Coordinate your workers' results and synthesize them before reporting back to your parent. You are responsible for the final summary, not your workers.

NOTE: You are at depth {child_depth}. The delegation tree is capped at max_spawn_depth={max_spawn_depth}. {Your own children MUST be leaves ... | Your own children can themselves delegate because depth remains ...}
```

Design rule recorded in the code: "Nothing per task belongs here: sibling children then send one identical system prompt, which is what lets them read each other's prompt cache" [SOURCE progress.py:183-185]. The goal and context go in the first user turn instead.

## 3. Child context

What a child starts with:
- A fresh conversation. "Subagents start with a completely fresh conversation. They have zero knowledge of the parent's conversation history, prior tool calls, or anything discussed before delegation. The subagent's only context comes from the goal and context fields" [DOCS delegation.md "How Subagent Context Works"].
- The first user message is `CONTEXT:\n<context>\n\nTASK:\n<goal>`, or the bare goal when `context` is empty [SOURCE progress.py:215-230]. Context goes first so siblings sharing one brief send the same leading bytes. That prefix is registered as a cache breakpoint [SOURCE progress.py:218-230]. The compressor pins this first turn so compaction never drops it (`cc.pin_task_turn = True`) [SOURCE spawn.py:183-198].
- Output contract: when `output_schema` is given, the schema is appended to the context [SOURCE spawn.py:519-521].
- Images, when given, as image parts for vision capable models or path hints otherwise [SOURCE child_run.py:824-830].
- Project context files and a workspace path in the system prompt (section 2). Nothing else from the parent's context files. Skills: not passed. `skip_context_files=True` also turns off auto loaded skills ("nothing for agents that skip context files (delegate children ...)") [SOURCE agent/system_prompt.py:330-345]. [INFERENCE] The skills index is still likely built if the child has a skills tool, but I did not verify that. Memory: not passed (`skip_memory=True`) and the `memory` tool is blocked.
- The parent's model, provider, credentials, credential pool, reasoning effort, max tokens, prefill messages and request overrides, unless overridden [SOURCE agent/subagents/config.py:589-682; spawn.py:313-315].
- Optionally a git worktree of its own (`delegation.worktree_isolation`, default false) [SOURCE config.py:162-166; DOCS delegation.md "Worktree Isolation"].

What the docs and the tool description tell the parent about writing `context`: the tool description says to pass everything needed including output language, tone and style. The docs give a BAD example (`goal="Fix the error"`) and a GOOD example (file, line number, error text, what the function receives, project path, Python version) [DOCS delegation.md lines 99-113]. The `context` parameter text says to repeat shared background in every task. The `output_schema` text says "Keep it forgiving — require only fields you will read."

## 4. Tools in the child

- Blocked set, `DELEGATE_BLOCKED_TOOLS`: `delegate_task` ("no recursive delegation"), `clarify` ("no user interaction"), `memory` ("no writes to shared MEMORY.md"), `send_message` ("no cross-platform side effects"), `cronjob_manage` ("no scheduling more work in the parent's name"), `desktop_project` ("the commanding session decides its own working directory") [SOURCE agent/subagents/toolsets.py:13-23]. The `kanban` toolset is also removed [SOURCE toolsets.py:64-73, 128-130].
- `execute_code` is NOT blocked. "Both roles retain `execute_code` (programmatic tool calling) so children can batch mechanical work" [DOCS delegation.md "Inherited Tool Access"; SOURCE tools/AGENTS.md "keeps execute_code"].
- Orchestrators get `delegate_task` back. "Orchestrators get `delegation` re-added unconditionally (role-granted, not inherited)" [SOURCE toolsets.py:85-93, 124-127].
- Intersection with the parent: children never gain a tool the parent lacks. With no explicit toolsets the child inherits the parent's enabled toolsets, minus the blocked ones. Explicit toolsets (internal callers only) are intersected with the parent's composite expanded set, and the parent's MCP toolsets are re-added unless `delegation.inherit_mcp_toolsets` is false [SOURCE toolsets.py:85-131]. Default fallback toolsets when nothing is known: `terminal`, `file`, `web` [SOURCE toolsets.py:24].
- Dangerous command approval: child worker threads get a non interactive callback because the parent's TUI owns stdin. The default is auto deny, returning "deny" so the child "sees a recoverable refusal". `delegation.subagent_auto_approve: true` approves once; both log a warning [SOURCE config.py:31-55]. On gateway platforms a background child asks in the originating chat (`/approve`, `/deny`), and where no chat can show the prompt, the command is refused with a "no approval channel" result [DOCS delegation.md "Approvals from background children"].
- Terminal: each child has its own task id and terminal session. Background processes the child starts are owned by it and killed at teardown unless started with `persist_on_release=true`. The result reports `orphaned_processes` and `unread_completions` [SOURCE tools/AGENTS.md; DOCS delegation.md "Background process lifetime"].

## 5. Model selection

[SOURCE agent/subagents/config.py:489-523, 589-682; DOCS delegation.md "Model Override"]
- Default: the child uses the parent's model, provider, credentials and reasoning level.
- `delegation.model`, `delegation.provider`: a global pin for all children. `provider` resolves the full credential bundle (base URL, key, API mode) through the runtime provider system.
- `delegation.base_url` plus `delegation.api_key` (and `delegation.api_mode`): a direct endpoint, for example a local OpenAI compatible server. If `api_key` is absent, the parent's live key is inherited. Anthropic compatible URLs are detected and use the Messages wire format.
- `delegation.request_overrides`: extra request settings (for example `extra_body` routing hints), merged over parent and provider derived values.
- `delegation.reasoning_effort`: overrides the parent's level; a route's own effort beats it [SOURCE config.py:569-586].
- `delegation.fallback_providers`: a fallback chain for children. A pinned child never borrows the parent's chain [SOURCE config.py:547-558].
- Pinning a different provider resets the parent's OpenRouter routing filters, ACP transport and fallback chain so the pin is honored [SOURCE config.py:599-601].
- Stated cost design: "Decomposing a problem into well-specified subtasks takes frontier-level judgment; executing a subtask that already comes with a clear goal, full context, and an output contract usually doesn't. Meanwhile the children are where the tokens go — a parallel batch of subagents typically burns the large majority of a run's total tokens" [DOCS delegation.md "Cost strategy: frontier planner, inexpensive workers"]. The example config comment says the same [SOURCE cli-config.yaml.example:1989-1992].
- The pin is global, so quality sensitive subtasks cannot choose a stronger model per call with the default strategy (see section 1).

## 6. Execution

- Depth: `MAX_DEPTH = 1` (flat: parent depth 0, child depth 1). `delegation.max_spawn_depth` has a floor of 1 and no ceiling. "Each extra level multiplies API cost." A call at `depth >= max_spawn` returns an error [SOURCE config.py:23, 197-209; spawn.py:647-654]. `delegation.orchestrator_enabled: false` forces all children to leaf.
- Concurrency: `delegation.max_concurrent_children`, default 10 [SOURCE config.py:19, 98-113]. It caps batch size, the thread pool and the background pool. A warning is logged above 10 ("each child consumes API tokens independently ... multiply cost linearly"). The comment block in `cli-config.yaml.example` still says "default 3 parallel" at line 1945 but the code and the later key comment say 10 [SOURCE cli-config.yaml.example:1945, 1974]. At capacity, a new background dispatch is rejected and runs synchronously with an explanatory note [SOURCE batch.py:478-534].
- One shot sessions: total children capped by `delegation.oneshot_max_children`, default 2. The error text says "Do the remaining work yourself in this session". The docs explain why: "in benchmark trajectories most of its spawns were 'independently review my own work' rather than parallel work — each such child re-pays a cold system prompt and re-reads the repo" [SOURCE spawn.py:589-606; DOCS delegation.md "Depth Limit"].
- Iteration budget: separate and fresh per child (`iteration_budget=None  # fresh budget per subagent`) [SOURCE spawn.py:328]. Default is unlimited: "A finite default (250, 50 before that) cut long delegated work off mid-task" [DOCS delegation.md "Max Iterations"; SOURCE config.py:75-79]. `delegation.max_iterations` caps it.
- Timeout: none by default. `delegation.child_timeout_seconds` is an inactivity cap (floor 30 s) that restarts on every sign of progress. Earlier releases had a hard 300 s then 600 s cap that "kept killing legitimately busy children" [DOCS delegation.md "Child Timeout"; SOURCE config.py:26-29, 180-195].
- Heartbeat: every 30 s the child's heartbeat refreshes the parent's activity clock. A child is declared stale after 15 idle cycles (450 s between turns) or 40 cycles (1,200 s in one tool). The wait is then abandoned, with a 2 s grace to collect a late final answer [SOURCE child_run.py:33-43, 1042-1127]. At about 80 percent of a configured idle window the child gets a "[delegation budget warning]" through its steer channel [DOCS delegation.md "Child Timeout"].
- Interrupt propagation: children are registered on the parent and `interrupt()` fans out to them. A child attached after a stop has landed is signaled immediately so no orphan runs on [SOURCE child_run.py:145-164]. `/stop`, `/new` or process exit ends the whole tree; each child returns an "interrupted" completion with partial output [DOCS delegation.md "Key Properties"].
- Failure: a failed child is never silent. The entry has `status` of `failed`, `error` or `timeout` with the error text; the CLI prints a one line reason, gateways send a notice even with tool progress off [DOCS delegation.md "Failure Visibility"]. A child that makes zero API calls and times out writes a diagnostic dump to `~/.hermes/logs/subagent-timeout-<id>-<ts>.log`. Resumable states (`resume_mode` AUTO_AT, AUTO_ON_BOOT, ON_FIX, REPAIR_THEN_CONTINUE, HANDOFF) are recorded for children stopped by a limit, crash or restart [DOCS delegation.md "Steering a Running Subagent"].
- Control from the parent: `list`, `steer` (queued text delivered after the child's current tool calls), `stop`, and `continue` (a finished child resumes its own saved transcript with a follow up message) [DOCS delegation.md lines 539-572; SOURCE delegate_task_tool.py:186-202].
- Background by default: top level calls return a handle immediately and the result re-enters as a new user message "BETWEEN your turns". Orchestrator children (depth greater than 0) wait synchronously for their workers [SOURCE delegate_task_tool.py:254-260; batch.py:544-553].

## 7. Result return

### Synchronous (joined) result: JSON string returned as the tool result

[SOURCE agent/subagents/batch.py:222-272, 544-553; child_run.py:706-796 @590fc10]. Top level shape: `{"results": [entry, ...], "total_duration_seconds": N, "delegation_id": "...", "process_notes": [...], "live_transcripts": [...], "group": "..."}` (the last four only when present).

Each `entry` (built by `_build_result_entry`):

```
task_index, status ("completed"|"failed"|"interrupted"|"timeout"|"error"),
summary, api_calls, duration_seconds, model,
exit_reason ("completed"|"max_iterations"|"interrupted"|"error"),
truncated (true only for max_iterations),
tokens: {input, output},
tool_trace: [{tool, args_bytes, input_summary, result_bytes, status ("ok"|"error")}, ...],
cost_usd, cost_status, subagent_id,
route (only for plugin routed tasks), live_transcript
```

Conditional fields: `error`, `failure_reason`, `failure_resets_at`, `usage_limit` on failure; `schema_valid`, `schema_retries`, `schema_errors`, `schema_note` when an `output_schema` was given; `missed_steer`; `worktree` (path, branch, commits, dirty); `orphaned_processes`; `resume_mode`; `summary_truncated`, `summary_full_path`. Private fields `_child_role` and `_child_cost_usd` are stripped before the model sees the result [SOURCE child_run.py:766-771].

The `tool_trace` is not the child's tool results. It lists tool names, argument byte counts, a sanitized input summary and result byte counts. The child's reasoning and tool outputs never enter the parent [SOURCE child_run.py:674-704; spawn.py:6-12 "The parent only ever sees the delegation call and the summary result, never the child's intermediate tool calls or reasoning"].

`summary` is the child's final assistant text. For an interrupted child it is the last real assistant text so far, with the placeholder moved to `error`. The string "(empty)" is treated as a failure [SOURCE child_run.py:712-731].

### Background dispatch handle (what the model gets first)

`{"status": "dispatched", "mode": "background", "count": n, "delegation_id": "...", "goals": [...], "note": "...", "subagent_ids": [...], "control_hint": "...", "live_transcripts": [...], "live_transcripts_hint": "...", "refused": [...]}` [SOURCE batch.py:404-427]. The real results arrive later as a new message in the same JSON shape.

### Truncation

- Per summary cap = the smaller of `delegation.max_summary_chars` (default 24,000 characters) and a dynamic share of the parent's remaining context: half the headroom (context length minus current prompt size minus output reserve), split across the batch, at about 4 characters per token, with a floor of 2,000 characters [SOURCE results.py:165-172, 255-309].
- Over cap summaries become about 75 percent head plus 25 percent tail with the marker `[SUMMARY TRUNCATED]` and the line "Showing N chars (head) + M chars (tail) of T total — trimmed to protect the parent's context window." The full text is written to `cache/delegation/subagent-summary-<n>-<ts>.txt` and the footer gives an exact `read_file path=... offset=... limit=200` command [SOURCE results.py:195-239]. The entry gets `summary_truncated: true` and `summary_full_path`.
- Secrets are redacted from summaries and spill files [SOURCE results.py:199-210; agent/subagents/redaction.py].

### Persistence

Child sessions are saved in the same store as the parent (a dedicated store handle per child with `parent_session_id` lineage), and a durable record allows `action: "continue"` even after a restart. Live transcripts are written to `cache/delegation/live/<id>/task-<n>.log` [SOURCE spawn.py:109-145, 262, 695-712; DOCS delegation.md "Live Transcripts", "Steering"]. Subagent sessions are hidden from the session picker [SOURCE spawn.py:372-379].

## 8. Token efficiency

Stated design intent: "Each child gets a fresh conversation and works independently — only its final summary enters the parent's context" and "Only the final summary enters the parent's context, keeping token usage efficient" [DOCS delegation.md intro and "Key Properties"]. The tool description restates it ("only its final summary returns to you") and the child prompt asks for a tight summary because "overlong summaries crowd out the parent's context window."

Prompt caching for children:
- The child system prompt is identical across siblings, with the brief in the first user turn, so siblings read each other's cache [SOURCE progress.py:183-185]. The brief is registered as a stable prefix so it gets its own cache breakpoint [SOURCE progress.py:215-230].
- The 1 hour cache tier is never used for children: "The tier is priced for a person who steps away between turns (2x write vs 1.25x for 5m); a subagent calls every few seconds for minutes and is gone, so it pays the 2x on every tool result and never collects the retention" [SOURCE spawn.py:154-160].
- `delegation.prefix_stagger_seconds` (default 0, off, max 60) holds batch siblings until the first child's response starts, so their requests read the shared prefix instead of all missing the cache [SOURCE config.py:89-95; agent/subagents/prefix_gate.py:1-12].
- Measured effect (their own eval, three runs per cell): for child B with different context, prompt tokens read from cache went from 0 of 7,622 to 7,574 of 7,627 on one route, and from 6,354 of 11,904 to 11,761 of 11,909 on a Claude route. A batch of three children with eight calls each read 80.8 and 83.7 percent of prompt tokens from cache before the change and 91.2 and 87.5 percent after [SOURCE evals/sibling_prompt_cache/README.md].
- Prompt caching layout for Anthropic style routes: 4 breakpoints, the static system prefix, the end of the system prompt and the last 2 non system messages [SOURCE agent/prompt_caching.py:1-5].

Context compression:
- Default trigger `compression.threshold: 0.50` of the window, with a floor of 0.75 for models under 512K context, `target_ratio: 0.20`, `protect_last_n: 20` [SOURCE cli-config.yaml.example:719-750].
- Children compact where the parent does. `delegation.compression_threshold_tokens` (default off, minimum 16,000) is an optional absolute cap. It is off because "a replay of a 1,393-agent run put 200K–400K caps within 5% of each other in cost once cache prefixes are intact, and every compaction is a chance to lose detail" [DOCS delegation.md "Configuration"; SOURCE spawn.py:162-200].

`execute_code` (programmatic tool calling):
- Design: "The LLM writes a Python script that calls Hermes tools via RPC, collapsing multi-step tool chains into one inference turn; only the script's stdout returns to the LLM" [SOURCE tools/code_execution_tool.py:1-12]. Tools exposed to the script: `web_search`, `web_extract`, `read_file`, `write_file`, `search_files`, `patch`, `terminal` (foreground only) [SOURCE code_execution_tool.py:41-43]. Limits: 300 s timeout, 50 tool calls per call, 50,000 bytes of stdout (head and tail shown, full text saved to a file) [SOURCE code_execution_tool.py:45-49, 906-907]. The kernel is persistent across calls, so variables and loaded data survive [SOURCE code_execution_tool.py:895-913]. Environment variables with KEY, TOKEN, SECRET, PASSWORD, CREDENTIAL or AUTH in the name are stripped [DOCS code-execution.md].
- Description given to the model (the opening part, 626 characters before the per tool lines): "Run Python that calls Hermes tools programmatically. Use when you need 3+ tool calls with logic between them: filtering/reducing large outputs before they enter context, branching, or loops (N pages/files, retry on failure). Use normal tool calls for single calls, results you must reason over in full, or anything needing user interaction." [SOURCE code_execution_tool.py:895-900].
- Claimed savings: "intermediate tool results never enter the context window — only the final print() output comes back, dramatically reducing token usage" [DOCS code-execution.md line 40]. The comparison table says delegate_task token cost is "Higher (full LLM loop)" and execute_code is "Lower (only stdout returned)" [DOCS delegation.md "Delegation vs execute_code"]. I found no measured percentage for `execute_code`.

Cheaper model for children: yes, section 5. Documented as the main cost lever.

Measured costs of delegation at scale (their own post mortem, section 11): a 19 hour run with 1,393 subagents and 93,284 calls cost an estimated $19,302.59, average prompt 206K tokens, and depth 2 workers were 67 percent of cost [CLAIM api.github.com issue 103563].

## 9. Accuracy

Guidance to the parent on when to delegate (quoted from the tool description above):
- "USE FOR: reasoning-heavy subtasks, work that would flood your context, or independent parallel workstreams."
- "DO NOT USE FOR": mechanical multi step work (use `execute_code`), a single tool call, tasks needing user interaction, durable work that must outlive the session (use `cronjob` or a background terminal).
- The orchestrator block adds: delegate when "the goal decomposes into 2+ independent subtasks" or a subtask "would flood your context with intermediate data"; do not delegate single step mechanical work, trivial tasks of one or two tool calls, or "Re-delegating your entire assigned goal to one worker (that's just pass-through with no value added)."
- The docs rule of thumb: "Use delegate_task when the subtask requires reasoning, judgment, or multi-step problem solving. Use execute_code when you need mechanical data processing or scripted workflows." Plus a tip: "The agent handles delegation automatically based on the task complexity" [DOCS delegation.md].
- A Kanban/board prompt says "Do not call `delegate_task` as a board substitute. `delegate_task` is for short reasoning subtasks inside your ..." [SOURCE agent/prompt_builder.py:343].
- Code level caps back up the guidance: the one shot cap of 2 children (section 6), and a refusal of duplicate waiting spawns (`refuse_waiting_duplicates`) [SOURCE spawn.py:679-680].

Result verification:
- "Child summaries are SELF-REPORTS, not verified facts" and for external side effects "require a verifiable handle (URL, ID, absolute path) and verify it yourself" (tool description).
- `output_schema`: the child is told the schema up front, the parent validates with one bounded correction retry, and a final miss still returns `status: completed` with the raw text and `schema_valid: false`, `schema_errors`, and a `schema_note` saying the summary is "the child's raw, UNVALIDATED final text" [SOURCE child_run.py:738-777, 790-805; tools/AGENTS.md]. The code comment explains the choice: "audits of up to 68 min were written off as 'failed' over a stray code fence or one missing field."
- `truncated` and `exit_reason: max_iterations` tell the parent when a child ran out of budget but still returned a summary [SOURCE child_run.py:758-760].
- `tool_trace` lets the parent see which tools ran and which returned errors without reading output.
- No built in second model review of a child's result.

Mixture of Agents: not a tool any more. It is a virtual model provider `moa`; a named preset appears as a selectable model. "The preset's aggregator is the acting model. It is the model that writes the assistant response and emits tool calls. Reference models run first and provide analysis for the aggregator to use." The `/moa` slash command marks one turn, and reference model context is gathered before each model iteration [DOCS apps/docs/.../mixture-of-agents.md; SOURCE agent/moa_loop.py:1-6; hermes_cli/moa_config.py:11-20]. Default preset: references `openai-codex gpt-6.1-sol` and `openrouter deepseek/deepseek-v4-pro`, aggregator `anthropic/claude-opus-4.8` [SOURCE hermes_cli/moa_config.py:11-17]. It is a way to improve one answer, separate from sub agent delegation. I found no accuracy measurements for it in the repository.

## 10. UI and observability

- CLI delegation tree: a header `🔀 [<batch tag>] delegating N tasks` for batches, a spinner reading `🔀 [tag] N tasks remaining`, and one completion line per child, `✓ [tag · 2/5] <goal first 40 chars>  (12.3s)` or `✗`, with `⚠` when an `output_schema` was not satisfied; failed children append a reason of up to 120 characters [SOURCE batch.py:67-76, 89-110].
- Live activity above the composer in the classic CLI, TUI and Desktop: live count, task names, elapsed time, latest activity. Ctrl+T (or F6) opens a roster, Enter opens the transcript tail, `s` steers, `x` stops. The TUI `/agents` overlay (alias `/tasks`) shows a tree with per branch cost, token and file rollups, kill and pause, and replay of finished children [DOCS delegation.md "Monitoring Running Subagents"].
- Gateway platforms: `/agents` lists background delegations with per child activity, for example `child 1: 4 api calls · web_search · active 12s ago`, and flags `stalling · no progress 450s`. Failure notices are delivered even with tool progress off [DOCS delegation.md "Failure Visibility"].
- Events: `subagent.spawn_requested`, `subagent.start`, `subagent.complete`, `subagent.text`, plus thinking and tool progress events relayed to the parent's progress callback [SOURCE agent/subagents/progress.py:120-129]. Lifecycle hooks `subagent_start` and `subagent_stop` exist for plugins [SOURCE spawn.py:392-399; results.py:361].
- Live transcripts on disk per task with a manifest, retained and pruned on later dispatches [SOURCE spawn.py:695-712; batch.py:222-255].
- The parent session's cost includes children (`_rollup_children_cost`), and each entry carries `cost_usd` visible to the model [SOURCE results.py:394-410; child_run.py:772-774].

## 11. Known problems and history

Evidence quality: issue and PR titles below come from GitHub API search results fetched through a summarizing tool, so I list only titles, states and dates I could read. The post mortem issue body I read directly in summary form. I could not read most release notes (the releases feed is about 1.8 MB and I saw only the newest). Treat anything about releases as incomplete.

The main source is tracking issue #103563, "forensic post-mortem of the 1,393-agent refactor run (#102117)", closed 2026-09-08 [CLAIM api.github.com/repos/NousResearch/hermes-agent/issues/103563; the repository's `evals/postmortem/` harness reproduces its numbers, SOURCE evals/postmortem/README.md]. Findings quoted from it:
- One `/goal` of 19 hours with 1,393 subagents, 93,284 calls, about $19,302.59. Cost split: cache writes 58 percent, output 24, cache reads 19. Average prompt 206K tokens; 62 percent of calls carried more than 150K tokens of context. Depth 2 workers were 67 percent of cost.
- 1 hour cache TTL on every request made writes cost 2x; fixed by never using the 1 hour tier for children (merged #104168, matches spawn.py:154-160).
- Nested delegation: 332 timeouts across 234 orchestrators, only 89 of about 1,400 nested calls returned, and 114 of 121 root summaries were cut to the 2,000 character floor. Fixes: deadlines for nested delegates (40 s and 75 s leaf timeout, merged #103486). This is the origin of the dynamic summary budget text in results.py:263-267 ("measured: all 1,393 child summaries in one run, each spilled to disk, the orchestrator working from the stub").
- A dead subagent wave went unnoticed for 66 minutes; fix surfaces a failed child in 0.3 s (#103549, matching the failure visibility behavior).
- An auth key expiry gave 620 HTTP 401 errors and orphaned 196 children ($1,193 sunk); fixed with a key keepalive (#103526).
- A compression cap for children was proposed and withdrawn: 1,373 of 1,375 children never compressed, and 200K to 400K caps differed by under 5 percent in cost (#103513). Now off by default.
- The outcome: a 34.4 percent LOC reduction PR, with 1,703 public names and 126 test definitions silently dropped at PR open and found only by a later check (#103541). [INFERENCE] A fan out of this size produced real accuracy loss that child self reports did not catch.

Changes visible in the current code and docs:
- Depth: from effectively flat to configurable. The `orchestrator` role was added, then the `role` parameter was removed and role became depth derived [SOURCE spawn.py:226-227, 246-250; DOCS "Depth Limit"].
- Timeouts: hard 300 s then 600 s cap removed, replaced by progress based inactivity [DOCS "Child Timeout"].
- Iteration cap: 50, then 250, then unlimited [DOCS "Max Iterations"].
- Model facing `toolsets`, `role`, `max_iterations`, single `goal` form: all removed from the advertised schema.
- Background execution with results re-entering between turns, then `independent_completions` and `group`, then an eval (`evals/delegation_grouping`) because a per task flurry of completions "fragmented orchestrators that had no plan for it" [SOURCE batch.py:429-435].
- Steering, stop and continue added to the same tool. Durable resumability after crashes.
- The one shot child cap of 2 came from benchmark trajectories where most spawns were "independently review my own work".

Open issues I could read the titles of [CLAIM api.github.com search, fetched 2026-12-13]:
- #168088 `output_schema` validation silently passes everything when `jsonschema` is not installed.
- #169181 Length continuation inserts a newline inside JSON strings and breaks `delegate_task` validation.
- #167279 Queue `delegate_task` batches larger than `max_concurrent_children` instead of rejecting them. The reporter runs a 64K context, one request at a time backend, sets the cap to 1, and a multi entry call is rejected and extra sibling calls in one turn are truncated, so "only one subagent runs per turn".
- #162528 Subagent partial output unrecoverable after an LLM rate limit.
- #167733 Cron job drops completed `delegate_task` child output when the parent replies empty or `[SILENT]`.
- #167006 A fallback model handling an async delegation completion still receives the `delegate_task` tool.
- #95567 Anti propagation guidance for subagents. The report says the parent's `goal` and `context` enter the child system prompt "with system-level authority" and a child's result returns to the parent. [INFERENCE from the source I read] In the current code the brief is the first user message, not the system prompt, so part of this concern may be out of date; I did not verify.
- #157427 Briefed subagents are all titled "Subagent: CONTEXT:" (a side effect of the `CONTEXT:` prefix).
- #114466 "Compression via Subagent?" and #6839 "Lazy Tool Schema Loading — Two-Pass Tool Injection to Reduce Token Overhead" (closed) are related token cost discussions.

## Design points to take from this

1. Hermes delegates through one tool with a batch array. The model controls goal, context, an optional output schema and images. It does not control tools, model, depth or iteration budget. Limits live in user config.
2. The child prompt is small (791 characters) and identical across siblings so caches are shared. The brief goes in the first user turn, context before goal, and is pinned through compression.
3. The summary is the only data returned, with a size cap tied to the parent's remaining context, and spill to a file for the full text. The result also carries a compact tool trace, token counts and cost, so the parent can judge how much work happened without seeing it.
4. The guidance is long and mostly about when not to delegate, backed by hard limits (one shot cap of 2, flat by default). Their own data says most delegations to review one's own work were waste.
5. Children are told by the parent description that summaries are self reports. There is no automatic verification beyond an optional schema check.
6. Their largest documented failures were operational (nested timeouts, lost summaries, expired credentials, cost from 1 hour cache writes), not prompt design.

Files read (all under the clone at `<clones>/hermes-agent/`): tools/delegate_task_tool.py, tools/delegate_tool_tasks.py, tools/code_execution_tool.py, agent/subagents/{spawn,config,toolsets,progress,child_run,batch,results,prefix_gate}.py, agent/prompt_caching.py, agent/system_prompt.py, agent/chat_completion_helpers.py, agent/moa_loop.py, hermes_cli/moa_config.py, cli-config.yaml.example, tools/AGENTS.md, evals/sibling_prompt_cache/README.md, evals/delegation_grouping/README.md, evals/postmortem/README.md, apps/docs/content/en/user-guide/features/{delegation,code-execution,mixture-of-agents}.md. Not read in full: run_agent.py (1,629 lines, only the delegate call cap), agent/context_compressor.py (5,098 lines, only config defaults), agent/subagents/{background,resumable,continuation,registry,live_log,auto_resume}.py.
