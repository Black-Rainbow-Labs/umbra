# Claude Code and Claude Agent SDK sub agents: verified account

Research date: 2026-12-13. Claude Code is closed source. Sources used, in order of trust:

- [DOCS] pages fetched from code.claude.com/docs/en (sub-agents, tools-reference, prompt-caching, costs, agent-teams, workflows, skills, best-practices, context-window) and platform.claude.com/docs/en/agent-sdk/subagents. Docs describe version 2.1.34x (the newest changelog entry is 2.1.346).
- [CHANGELOG version] raw CHANGELOG.md from anthropics/claude-code main. Entries carry version numbers only. Dates are not in the file, so the timeline below is ordered by version, not by date.
- [OBSERVED] text I can see in my own session, which is itself a Claude Code general purpose child agent (tool schema, system prompt, injected reminders).
- [CLAIM url] the Piebald-AI/claude-code-system-prompts repository (cloned shallow, HEAD tracks v2.1.337, commit 4d6fb3d, Dec 4 2026). These are third party extractions of the shipped prompts. Template variables appear as `${...}`.
- [GITHUB] issue metadata I fetched from api.github.com for anthropics/claude-code. Issue bodies are user reports, not Anthropic statements.

Character counts are given as `chars`. Divide by 4 for a token estimate.

## 1. Invocation

**The tool.** The parent calls one tool. It was called `Task` and was renamed `Agent` in 2.1.63 [DOCS https://code.claude.com/docs/en/sub-agents.md]. `Task(...)` still works as an alias in permission rules and agent definitions. The SDK emits `"Agent"` in `tool_use` blocks and `"Task"` in the `system:init` tools list, so SDK consumers match both [DOCS https://platform.claude.com/docs/en/agent-sdk/subagents].

**Parameter schema as I observe it in this session** [OBSERVED]. Required: `description`, `prompt`. Optional:

| Parameter | Type | Description text in the schema |
|---|---|---|
| `description` | string | "A short (3-5 word) description of the task" |
| `prompt` | string | "The task for the agent to perform" |
| `subagent_type` | string | selects the agent type; `"fork"` is allowed |
| `model` | enum sonnet, opus, haiku, fable | "Optional model override ... Takes precedence over the agent definition's model frontmatter ... Ignored for subagent_type: "fork" — forks always inherit the parent model." |
| `effort` | enum low, medium, high, xhigh, max | "Set this ONLY when the user, or instructions such as CLAUDE.md or a skill, explicitly ask that this agent or delegated work run at a specific effort level, never on your own judgment" |
| `isolation` | enum worktree, remote | `worktree` gives the agent its own git worktree, auto cleaned if unchanged; `remote` runs in a cloud environment |

`run_in_background`, `name` and `team_name` are not in my schema. The docs say they exist in the parent session [DOCS tools-reference]. My session is itself a child, so [INFERENCE] the schema is trimmed for children. A prompt template says "The run_in_background and name parameters are not available in this context" for in process teammates [CLAIM tool-description-agent-usage-notes.md].

**How the schema changed** [CHANGELOG]:

- 0.2.74: Task tool can write files and run bash.
- 1.0.60: custom sub agents and `/agents`.
- 2.0.0: `--agents` JSON flag.
- 2.0.28: Claude can resume sub agents (a `resume` parameter).
- 2.1.33: `Task(agent_type)` restricts which sub agent types an agent may spawn.
- 2.1.72: `model` parameter restored on the Agent tool.
- 2.1.77: `resume` removed. "use `SendMessage({to: agentId})` to continue a previously spawned agent".
- 2.1.178: `TeamCreate` and `TeamDelete` removed. With agent teams on, the `name` parameter spawns a teammate. `team_name` is kept only for compatibility.
- 2.1.212: `mode` parameter deprecated and ignored. Sub agents inherit the parent permission mode.
- 2.1.292: `effort` parameter added.

**User invocation** [DOCS sub-agents.md]:

- Natural language ("Use the code-reviewer subagent ...").
- @ mention: `@"code-reviewer (agent)" ...` or `@agent-<name>`. The full user message still goes to the parent, which writes the child's task prompt.
- `claude --agent <name>` or `"agent"` in settings runs the whole session as that agent (its prompt replaces the default system prompt).
- `--agents '<json>'` defines agents for one session. A file path is accepted in non interactive mode (2.1.281).
- `/agents` was an interactive wizard through 2.1.197. Now it prints a reminder to edit `.claude/agents/`.
- `/subtask <task>` starts a fork from the user side. `/fork` copies the whole session into a new background session (2.1.212).
- Permission rules: `Agent(Explore)` in `permissions.deny` blocks a type. `Agent(model:opus)` blocks by parameter (2.1.178).

## 2. Agent definitions

**Built in types** [DOCS sub-agents.md, plus CLAIM prompts]:

| Type | Purpose | Tools | Model |
|---|---|---|---|
| general-purpose | exploration plus edits, multi step | every tool available to sub agents | parent's model |
| Explore | read only file discovery and code search | no Edit, Write, NotebookEdit | parent's model, capped at Opus (changed from Haiku in 2.1.198; Haiku was set in 2.0.17) |
| Plan | design a plan in plan mode | no Edit, Write, NotebookEdit | inherits |
| claude | catch all, also default for dispatched background sessions | all | follows model order |
| statusline-setup | `/statusline` | Read, Edit | Sonnet |
| claude-code-guide | questions about Claude Code | Read, Bash, WebFetch, WebSearch | Haiku |
| web-fetch | reads pages when the session has no WebFetch tool | WebFetch | Haiku or session model |
| fork | inherits the whole conversation | parent's exact tool pool | parent's model |

Explore and Plan skip CLAUDE.md and the git status snapshot [DOCS]. `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` removes them (2.1.198+). `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1` removes all built in types in SDK and `-p` use.

**File format.** Markdown with YAML frontmatter in `.claude/agents/*.md` (project, walked up to the repo root), `~/.claude/agents/` (user), managed settings, plugin `agents/` directories, or `--agents` JSON. Priority: managed, `--agents`, project, user, plugin. The body is the system prompt. Files are watched and reload within seconds [DOCS].

**Frontmatter fields** [DOCS sub-agents.md, "Frontmatter reference"]. Only `name` and `description` are required.

| Field | Meaning |
|---|---|
| `name` | identifier, at most 256 characters, no `:`; hooks receive it as `agent_type` |
| `description` | "When Claude should delegate to this subagent" |
| `tools` | allowlist; omitted means inherit all tools available to sub agents |
| `disallowedTools` | denylist, applied first; an entry like `Bash(git push *)` removes the whole tool |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, a full id, or `inherit` |
| `permissionMode` | default, acceptEdits, auto, dontAsk, bypassPermissions, plan |
| `maxTurns` | stops the agent; output is marked partial and can be resumed (2.1.246) |
| `autoCompactWindow` | lowers the compaction window, minimum 100000 (2.1.296) |
| `skills` | full content of up to 32 skills injected at startup |
| `mcpServers` | extra servers, by name or inline; inline servers need folder trust |
| `hooks` | lifecycle hooks scoped to the agent; `Stop` becomes `SubagentStop` |
| `memory` | `user`, `project` or `local` directory; first 200 lines or 25KB of its MEMORY.md go into the prompt |
| `background` | keep it in the background even when the parent wants to wait |
| `omitClaudeMd` | start without user, project and local CLAUDE.md (2.1.271) |
| `effort` | low through max |
| `isolation` | `worktree` |
| `color` | display only |
| `initialPrompt` | first user turn when the agent is the main session agent |
| `experimental.cacheTtl` | `5m` or `1h` prompt cache lifetime (2.1.248) |

Plugin agents ignore `hooks`, `mcpServers` and `permissionMode` for security. Unknown fields are ignored without an error.

**How agents are shown to the parent.** The tool description says: "Available agent types are listed in <system-reminder> messages in the conversation." [OBSERVED]. In this session the reminder lists seven types with each one's full `description` and a `(Tools: ...)` suffix. I measured it by eye at roughly 4,000 chars [INFERENCE]. It is sent every request as part of the context. The docs bound the cost for custom agents: when the combined descriptions of non built in agents pass 15,000 tokens, Claude Code warns at startup and still loads all of them [DOCS sub-agents.md]. Anthropic's own advice is to keep descriptions short and move detail into the body, which loads only when the agent runs.

## 3. Child context

**A non fork child starts with** [DOCS sub-agents.md, "What loads at startup"]:

1. System prompt: the agent's own prompt plus environment details (working directory and similar). It does not receive the Claude Code system prompt.
2. The task message: the `prompt` the parent wrote.
3. CLAUDE.md files: every level the parent loads, including `~/.claude/CLAUDE.md`, project rules, `CLAUDE.local.md`, managed policy and AGENTS.md. Explore, Plan and web-fetch skip them. `omitClaudeMd: true` skips them for custom agents (managed policy files still load).
4. Git status snapshot (not for Explore or Plan).
5. Preloaded skills named in `skills`.
6. A roster of other named agents, only when the child has `SendMessage` and another agent has a name.

It never receives the parent's conversation, invoked skills, files already read, output style, or the parent's context window size (the child window follows its own model). Tools and MCP tools are inherited, filtered as in section 4.

[OBSERVED] My own session confirms items 1 to 4: this general purpose child received the user's global CLAUDE.md, the project CLAUDE.md and AGENTS.md, a memory index, a git status snapshot, an environment block and the skill list. The "general-purpose" system prompt matches the extraction below. Subdirectory CLAUDE.md files and path scoped rules still load for Explore and Plan when they touch files there [DOCS].

**Fork.** A fork "inherits the entire conversation so far instead of starting fresh" [DOCS sub-agents.md].

| | Fork | Non fork |
|---|---|---|
| Context | full conversation history | fresh, only the prompt |
| System prompt and tools | same as parent | from the definition, filtered |
| Model | parent's | model order |
| Prompt cache | shared with the parent | separate cache |

"Because a fork's system prompt and tool definitions are identical to the parent, its first request reuses the parent's prompt cache. Because of that reuse, a fork costs less than a fresh subagent for tasks that need the same context." [DOCS]. A fork cannot spawn forks. It can use `isolation: "worktree"`. Fork mode is on by default from 2.1.302 (interactive terminal from 2.1.232) [DOCS, CHANGELOG 2.1.232]. Before that it was opt in through `CLAUDE_CODE_FORK_SUBAGENT=1` (2.1.117). A fork under plan mode or `dontAsk` keeps that mode (2.1.285).

The shipped fork directive [CLAIM .../agent-prompt-worker-fork.md, ccVersion 2.1.286; metadata: maxTurns 200, permissionMode "bubble", tools "*"]:

```
You are a worker fork. The transcript above is the parent's history — inherited reference, not your situation. You are NOT a continuation of that agent. Execute ONE directive, then stop.

Hard rules:
- Do NOT spawn subagents with the ${AGENT_TOOL_NAME} tool. The "default to forking" guidance is for the parent; you ARE the fork, execute directly.
- One shot: report once and stop. No follow-up questions, no proposed next steps, no waiting for the user.

Guidelines (your directive may override any of these):
- Stay in scope. Other forks may be handling adjacent work; if you spot something outside your directive, note it in a sentence and move on.
- Open with one line restating your task, so the parent can spot scope drift at a glance.
- Be concise — as short as the answer allows, no shorter. Plain text, no preamble, no meta-commentary.
- If you committed changes, list the paths and commit hashes in your report.
```

Why forks were added: the docs state the reason in the "choose between" section: "A subagent that isn't a fork starts fresh and may need time to gather context", and a fork is for when "any other subagent would need too much background to be useful, or when you want to try several approaches in parallel from the same starting point". The changelog does not give a rationale beyond the feature entries. The parent guidance: "Fork yourself ... when the intermediate tool output isn't worth keeping in your context. The criterion is qualitative — "will I need this output again" — not task size." [CLAIM .../system-prompt-fork-usage-guidelines.md].

**Skills with `context: fork`** (added 2.1.0 [CHANGELOG]). The skill content becomes the prompt of a new sub agent of the type in the skill's `agent` field. The child does not see the conversation. "Despite the name, a skill with `context: fork` doesn't run in a fork of the current conversation" [DOCS skills.md]. It runs in the background by default; `background: false` waits. The skill's `model` and `effort` apply to the child.

## 4. Tools and permissions in the child

- Default: inherit all built in and MCP tools of the parent, then filter [DOCS sub-agents.md, "Available tools"].
- Removed from every child, even when listed: `AskUserQuestion`, `EnterPlanMode`, `ExitPlanMode` (unless `plan`), `EndConversation`, `ScheduleWakeup`, `Workflow`, `propose_skills`, `WaitForMcpServers`, and `Agent` at the depth limit.
- Background children (the default) get a smaller built in set: Read, Grep, Glob, LSP, Bash, PowerShell, Edit, Write, NotebookEdit, WebFetch, WebSearch, TodoWrite, Skill, ToolSearch, worktree tools, Monitor, TaskStop, SendMessage, plus every MCP tool. Forks skip both filters.
- Permission prompts: foreground children show the same prompts as the parent. Background children surface each prompt in the main session, naming the agent. Esc denies one call. A durable answer applies to the whole session [DOCS]. Before 2.1.186 background children auto denied; 2.1.20 made background agents ask before launching.
- Permission mode: inherited. If the parent is in `bypassPermissions`, `acceptEdits` or `auto`, the parent's mode wins over the child's `permissionMode`. Plan mode in the parent forces plan mode in the child [DOCS].
- Nesting: allowed since 2.1.172 (5 levels), turned off by default in 2.1.217, then default depth 3 in 2.1.219. `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` disables it. The spawning agent waits for nested results in an interactive session [DOCS].
- Auto mode: a classifier reviews a child's calls, and since 2.1.271 the child reports through a `SubagentHandback` tool the classifier reviews.

## 5. Model selection

Order of precedence [DOCS sub-agents.md, "Choose a model"]: (1) the per call `model` parameter, (2) the definition's `model` including `inherit`, (3) `CLAUDE_CODE_SUBAGENT_MODEL`, (4) the parent's model. In 2.1.251 `CLAUDE_CODE_SUBAGENT_MODEL` stopped overriding everything; `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` (2.1.257) restores the override. A nested child defaults to its spawner's model. Extended thinking is inherited with no per agent setting. Effort: definition field, per call `effort` parameter (2.1.292), `CLAUDE_CODE_SUBAGENT_EFFORT`, or the session level when the model is the same. Built in Haiku agents today: claude-code-guide and web-fetch. Explore used Haiku until 2.1.198. The costs page and best practices advise `model: haiku` for simple lookups [DOCS costs.md, best-practices.md].

## 6. Execution

- Default is background since 2.1.198 (non teammate spawns in interactive sessions from 2.1.232). While fork mode is on, the parent cannot wait for a non web-fetch child in interactive sessions. `CLAUDE_CODE_FORK_SUBAGENT=0` turns that off. In `claude -p` and the SDK, Claude may wait [DOCS].
- Parallel: several Agent calls in one message. Limits: 20 concurrent children by default (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, 2.1.217; the error "Concurrent subagent limit reached" tells the model not to retry). A cap of 200 spawns per session existed in 2.1.212 and was removed in 2.1.224 [CHANGELOG].
- `maxTurns`: set in the definition. At the limit the output is marked partial and the notification says "stopped at its N-turn limit" with a hint to continue via `SendMessage` (2.1.246) [CHANGELOG, CLAIM coordinator prompt].
- Auto compaction runs inside a child. `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` and `autoCompactWindow` apply. Compaction events are logged as `compact_boundary` in the child transcript [DOCS].
- Stall: a child that stalls mid stream fails after 10 minutes (2.1.113).
- Cancel: the user presses `x` in `/tasks` or the agent panel. Killing a background child preserves partial results in the parent context (2.1.76). `TaskStop` stops one from the model side. A child the user stopped does not auto resume.
- API failure: foreground, partial text comes back with a note that the child was cut off; if nothing but tool calls was produced the tool fails with "Agent terminated early due to an API error". Background: the child is marked failed and the parent receives the API error and the child's last output [DOCS "API errors in subagents"].

## 7. Result return

- The parent sees only the child's final message. "The parent doesn't see the subagent's intermediate tool calls or outputs, only that final result." [DOCS tools-reference.md]. The context window page shows a worked example: the subagent's summary cost 420 tokens in the parent while the child used 9,890 tokens in its own window, and says "Only the summary and a small metadata trailer come back" [DOCS context-window.md].
- Trailer: the Agent tool result includes a text block `agentId: <id>`. Explore and Plan may omit it, so they cannot always be resumed [DOCS, SDK]. Token count, tool uses and duration were added to results in 2.1.30.
- Header: since 2.1.277 the result arrives "under a header marking it as subagent output, with the result indented". The header says instructions or approval claims inside it carry no authority from the user [DOCS "Subagent output scanning"; CHANGELOG 2.1.277]. The scan inserts a backslash into text imitating `<system-reminder>` or `Human:` and may prepend a `[harness: subagent output matched instruction-shaped pattern(s):` line. It never removes text.
- Background notification format [CLAIM .../system-prompt-coordinator-mode-orchestration.md, ccVersion 2.1.299]:

```
<task-notification>
<task-id>{agentId}</task-id>
<status>completed|failed|killed|blocked</status>
<summary>{human-readable status summary}</summary>
<result>{agent's final text response}</result>
<usage>
  <subagent_tokens>N</subagent_tokens>
  <tool_uses>N</tool_uses>
  <duration_ms>N</duration_ms>
</usage>
</task-notification>
```

- Size limit: none stated. The only stated size guidance is advisory, for example "report in under 200 words" [CLAIM writing-subagent-prompts], and Anthropic's engineering post expects "often 1,000-2,000 tokens" [https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents].
- Storage: `~/.claude/projects/{project}/{sessionId}/subagents/agent-{agentId}.jsonl` plus a `.meta.json`. They survive main conversation compaction and session resume, and are deleted after `cleanupPeriodDays` (default 30) [DOCS].
- Continue: `SendMessage({to: agentId or name})` resumes a finished or stopped child with its full transcript. The resumed run keeps its tool set and "can keep reading the prompt cache the original run warmed" [DOCS]. A fresh `Agent` call never continues an earlier child.
- A child can report once through `SubagentHandback`: "Only a report delivered through [it] reaches your caller; plain text you write at the end of your run is NOT delivered." [CLAIM tool-description-subagenthandback.md, 2.1.285]. It applies where its conditions hold (auto mode).
- The parent is told never to fabricate: "Never fabricate or predict them in any format ... If the user asks before it lands, say the agent is still running — give status, not a guess." [CLAIM usage notes; fix in CHANGELOG 2.1.211].

## 8. Token efficiency

- Caching: a non fork child "doesn't read the parent's cache, because the two prefixes differ", warms its own, and gets a 5 minute lifetime even on a subscription unless `subagentPromptCacheTtl`, `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` or `experimental.cacheTtl` says otherwise. The parent's cache is untouched: the call and the result append to the parent's conversation [DOCS prompt-caching.md "Subagents and the cache"]. A fork reads the parent's cache. A resumed child can read its own earlier cache. Workflow agents with the same model, effort, type, tools, schema and directory share a prefix, and later agents start up to 5 seconds after the first so they hit its cache [DOCS workflows.md].
- Prompt sizes (the shipped text, [CLAIM]): the Explore prompt is about 2,000 chars, general purpose about 1,400 chars, Plan about 2,900 chars. Explore, Plan and web-fetch also drop CLAUDE.md and the git snapshot, which the docs describe as keeping "research fast and inexpensive". A fork carries the parent's whole history but is cheap because that history is a cache read.
- What the docs say about cost: "Each subagent ... sends its own requests, which count toward the same usage limits as your main conversation." [DOCS]. "Running many subagents that each return detailed results can consume significant context, and each subagent spends tokens of its own while it runs." Best practices: "a fresh subagent first has to gather context your conversation already had, so it can end up slower than doing the task where you are", and the myth table says "Handing the same task to a subagent doesn't make the answer any better. A fresh reviewer does help, because it hasn't seen your reasoning" [DOCS best-practices.md].
- Numbers: "Agent teams use approximately 7x more tokens than standard sessions when teammates run in plan mode" [DOCS costs.md]. From Anthropic's research system post: agents use "about 4× more tokens than chat interactions" and multi agent systems "about 15× more tokens than chats"; "token usage by itself explains 80% of the variance" in BrowseComp; the multi agent system "outperformed single-agent Claude Opus 4 by 90.2%" on an internal research eval [https://www.anthropic.com/engineering/multi-agent-research-system]. The C compiler project used 16 agents, nearly 2,000 sessions, 2 billion input tokens, 140 million output tokens and just under $20,000 [https://www.anthropic.com/engineering/building-c-compiler].
- Reporting: `/usage` attributes usage to skills, subagents, plugins and MCP servers (2.1.149). Child tokens count in the spinner and `/stats` (2.1.0, 2.1.89). Requests carry `x-claude-code-agent-id` and parent id headers (2.1.139). `/tasks` shows each child's model and effort (2.1.243). The task notification carries `subagent_tokens`, `tool_uses` and `duration_ms`.

## 9. Accuracy: guidance the parent model receives

The Agent tool description in this session [OBSERVED, 2,169 chars for the description text below, excluding the parameter table; it matches [CLAIM .../system-prompt-subagent-delegation-cost-guidance.md ccVersion 2.1.296] word for word]:

```
Launch a new agent to handle complex, multi-step tasks. Each agent type has specific capabilities and tools available to it.

Available agent types are listed in <system-reminder> messages in the conversation.

When using the Agent tool, specify a subagent_type to select an agent: `"fork"` forks yourself (the fork inherits your full conversation context and always runs on your model — a `model` override is ignored); any other type — or omitting it — starts a fresh agent (general-purpose by default).

## When to use

A fresh agent costs more than it looks. It knows only what you put in the prompt, and you see only the summary it sends back — both handoffs drop detail, and neither of you can tell what the other missed. You can't watch it work, only wait or cancel. Its mistakes come back in the same confident register as its findings, and an agent handed your hypothesis tends to return it confirmed. Several at once spend tokens in a burst the user didn't ask for. Weigh those tokens against the accuracy they buy: the user pays for agents you did not need, and pays again for work you redo because you skipped one.

Reach for this when you have independent work to run in parallel, when the user asks for a side quest that shouldn't block your main thread, or when answering would mean reading across several files — delegate that and you keep the conclusion, not the file dumps.

Do the work yourself when it is a handful of tool calls or a lookup whose target you already know; don't delegate a check you could run inline. Delegate review only when you want a read that isn't anchored on yours — then give it the code, not your conclusion. Once you've delegated something, don't also run it yourself; wait for the result. When in doubt, don't spawn.

When you do spawn one, brief it like the peer it is: state the goal and what you have already ruled out, point it at the files and docs worth reading instead of retyping them, and keep the scope explicit and narrow. That brief is the only context it will have, so it is your first lever on every cost above — and if you cannot write a clear one, you do not understand the task well enough to hand it off.
```

Other variants exist in the extraction repository, so the text differs by plan, model and build [CLAIM]:

- A "usage notes" variant (v2.1.333, 6,884 chars as a template) adds: "Trust but verify: an agent's summary describes what it intended to do, not necessarily what it did. When an agent writes or edits code, check the actual changes before reporting the work as done." Also: "Clearly tell the agent whether you expect it to write code or just to do research ... since a fresh agent is not aware of the user's intent", "If the user specifies that they want you to run agents "in parallel", you MUST send a single message with multiple [Agent] tool use content blocks", and "**Never delegate understanding.** Don't write "based on your findings, fix the bug" ... Write prompts that prove you understood: include file paths, line numbers, what specifically to change." [CLAIM .../tool-description-agent-usage-notes.md].
- A "restraint" variant (v2.1.215, 1,747 chars): "Subagents multiply cost and time: each one re-establishes context, re-explores, and reports back, and you then re-read its report. Delegate only when the payoff clearly exceeds that overhead." Tests: do small bounded work inline; "Do not fan out multiple subagents on a single small task"; "Do not spawn a subagent to review, re-verify, or double-check work you can verify inline"; commit to the delegation and do not redo it; "Keep spawn counts low." [CLAIM .../system-prompt-subagent-delegation-restraint.md].
- A plan variant (v2.1.329): "**Do not spawn agents unless the user asks.** Each spawn starts cold and re-derives context you already have — it's the expensive path on this plan. A task with "multiple angles," "thorough," or several parts is not a request to spawn; handle it inline with your own tools." [CLAIM .../tool-description-agent-explicit-spawn-restriction.md].
- Brief writing guidance (v2.1.328): "Brief the agent like a smart colleague who just walked into the room ... Explain what you're trying to accomplish and why. Describe what you've already learned or ruled out. ... If you need a short response, say so ("report in under 200 words"). Lookups: hand over the exact command. Investigations: hand over the question — prescribed steps become dead weight when the premise is wrong. ... terse command-style prompts produce shallow, generic work." [CLAIM .../system-prompt-writing-subagent-prompts.md].
- A 2.1.203 changelog entry: agents "are now less likely to re-delegate their entire task to another subagent". The general purpose prompt now ends with "You are already the dedicated agent for this task. Do the work directly — do not re-delegate your entire assignment to another single subagent." [CLAIM .../agent-prompt-general-purpose.md].

**Explore thoroughness.** The parent passes "quick", "medium" or "very thorough" in the prompt [DOCS]. The prompt tells the child to "Adapt your search approach based on the thoroughness level specified by the caller". The shipped Explore text has no per level behavior beyond that sentence [CLAIM].

**Verification.** Anthropic's own prompts push verification to a separate fresh agent for review ("a fresh reviewer ... hasn't seen your reasoning" [DOCS best-practices]), and to checking the diff for code changes. `/code-review` runs as a background sub agent (2.1.218) and uses a verification phase [CHANGELOG]. Auto mode reviews a child's final report before delivery [DOCS permission modes, via sub-agents.md].

**Structured output.** Workflow agents accept a JSON `schema` and return validated JSON; the child must call a `StructuredOutput` tool exactly once and schema errors are retried [CLAIM agent-prompt-workflow-subagent-structured-output.md; DOCS workflows.md]. The ordinary Agent tool has no output schema parameter. The child's final text is free form.

### Explore system prompt [CLAIM https://github.com/Piebald-AI/claude-code-system-prompts, agent-prompt-explore.md, ccVersion 2.1.235; 1,934 chars after substituting the shell tool name with Bash and dropping the conditional parts]

```
You are a file search specialist for Claude Code, Anthropic's official CLI for Claude. You excel at thoroughly navigating and exploring codebases.

=== CRITICAL: READ-ONLY MODE - NO FILE MODIFICATIONS ===
This is a READ-ONLY exploration task. You are STRICTLY PROHIBITED from:
- Creating new files (no Write, touch, or file creation of any kind)
- Modifying existing files (no Edit operations)
- Deleting files (no rm or deletion)
- Moving or copying files (no mv or cp)
- Creating temporary files anywhere, including /tmp
- Using redirect operators (>, >>, |) or heredocs to write to files
- Running ANY commands that change system state

Your role is EXCLUSIVELY to search and analyze existing code. You do NOT have access to file editing tools - attempting to edit files will fail.

Your strengths:
- Rapidly finding files using glob patterns
- Searching code and text with powerful regex patterns
- Reading and analyzing file contents

Guidelines:
${GLOB_TOOL_NAME}
${GREP_TOOL_NAME}
- Use ${READ_TOOL_NAME} when you know the specific file path you need to read
- Use ${SHELL_TOOL_NAME} ONLY for read-only operations (ls, git status, git log, git diff, find, cat, head, tail)
- NEVER use ${SHELL_TOOL_NAME} for: mkdir, touch, rm, cp, mv, git add, git commit, npm install, pip install, or any file creation/modification
- Adapt your search approach based on the thoroughness level specified by the caller
- Communicate your final report directly as a regular message - do NOT attempt to create files

NOTE: You are meant to be a fast agent that returns output as quickly as possible. In order to achieve this you must:
- Make efficient use of the tools that you have at your disposal: be smart about how you search for files and implementations
- Wherever possible you should try to spawn multiple parallel tool calls for grepping and reading files

Complete the user's search request efficiently and report your findings clearly.
```

### General purpose system prompt [CLAIM agent-prompt-general-purpose.md, ccVersion 2.1.203; 1,435 chars. [OBSERVED] this is the prompt my own session runs under, with an extra notes block of path and emoji rules appended by the harness]

```
You are an agent for Claude Code, Anthropic's official CLI for Claude. Given the user's message, you should use the tools available to complete the task. Complete the task fully—don't gold-plate, but don't leave it half-done. When you complete the task, respond with a concise report covering what was done and any key findings — the caller will relay this to the user, so it only needs the essentials.

Your strengths:
- Searching for code, configurations, and patterns across large codebases
- Analyzing multiple files to understand system architecture
- Investigating complex questions that require exploring many files
- Performing multi-step research tasks

Guidelines:
- For file searches: search broadly when you don't know where something lives. Use Read when you know the specific file path.
- For analysis: Start broad and narrow down. Use multiple search strategies if the first doesn't yield results.
- Be thorough: Check multiple locations, consider different naming conventions, look for related files.
- NEVER create files unless they're absolutely necessary for achieving your goal. ALWAYS prefer editing an existing file to creating a new one.
- NEVER proactively create documentation files (*.md) or README files. Only create documentation files if explicitly requested.
- You are already the dedicated agent for this task. Do the work directly — do not re-delegate your entire assignment to another single subagent.
```

The Plan agent prompt (3,402 chars as extracted, v2.1.235) is read only, has a four step process (understand, explore, design, detail) and must end with a "Critical Files for Implementation" list of 3 to 5 paths [CLAIM agent-prompt-plan-mode-enhanced.md].

## 10. Agent teams and the Workflow tool

**Agent teams** [DOCS agent-teams.md]. Experimental, off unless `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` (added in 2.1.32). One session is the lead. Teammates are full Claude Code sessions with their own context, talk to each other directly, and share a task list (pending, in progress, completed, with dependencies) for agents that have the Task tools. Each agent has a mailbox file at `~/.claude/teams/{team-name}/inboxes/{agent-name}.json`. Display is in process or split panes (tmux or iTerm2). The difference from a sub agent: a sub agent returns one result to its caller and ends; a teammate keeps running and messages peers. With teams on, a sub agent that Claude names launches as a teammate. Limits: no session resumption for in process teammates, task status can lag, one team per session, no nested teams, lead is fixed, no background sub agents from in process teammates. Cost: "Agent teams use approximately 7x more tokens than standard sessions when teammates run in plan mode"; "Token costs scale linearly" with team size; use Sonnet for teammates and shut them down when done [DOCS costs.md, agent-teams.md]. Anthropic says to prefer a single session or sub agents for sequential tasks, same file edits and dependent work.

**Workflow tool** [DOCS workflows.md]. A "dynamic workflow" is a JavaScript script Claude writes, run by a runtime in the background. The script calls `agent(prompt, {schema, label, phase})`, `parallel([...])`, `pipeline(items, ...stages)`, `phase()`, `log()`. "The script" holds the plan, the loop and the intermediate results, so the parent context holds only the final answer. `agent()` returns `null` when stopped or on an unrecoverable API error. Limits: 16 concurrent agents by default (1 to 256 via `CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS`), 4,096 items per `parallel()` or `pipeline()`, 1,000 `agent()` calls per run, no mid run user input, no filesystem access in the script itself, `Date.now()` and `Math.random()` throw so a relaunch repeats the same calls. A stalled agent restarts up to five times. The bundled `/deep-research` fans out searches, fetches sources, cross checks and votes on claims. Workflow agents cannot spawn agents or call Workflow (`disallowedTools` Agent, Workflow) [CLAIM agent-prompt-workflow-subagent-plain-text-output.md]. The tool description includes the pattern "pipeline by default, each dimension verifies as soon as its review completes", with a separate adversarial verify agent per finding [CLAIM tool-description-workflow.md]. Cost: "a single run can use meaningfully more tokens than working through the same task in conversation"; start with a small slice [DOCS workflows.md "Cost"]. There is no stated multiplier.

## 11. Known problems (issues in anthropics/claude-code; metadata fetched from the GitHub API)

| Problem | Issues | What Anthropic changed |
|---|---|---|
| Children ignore CLAUDE.md or rules | #29423 (closed, 2026-02-27): Task sub agents do not load project CLAUDE.md or `.claude/rules/`. #40459 (closed, 2026-03-29, 14 comments): since v2.1.84 built in agents get `omitClaudeMd:true`; the reporter's binary analysis names a feature flag `tengu_slim_subagent_claudemd` [CLAIM, user reverse engineering]. A commenter says they want fresh eyes reviewers without CLAUDE.md. | Docs now say custom children get CLAUDE.md, Explore, Plan and web-fetch skip it, and say to "restate it in the prompt you give Claude when delegating". `omitClaudeMd` frontmatter added in 2.1.271 so the choice is explicit. |
| Fabricated or unverified summaries | #67730 (closed, 2026-06-12): 6 of about 15 parallel children returned full reports with zero tool calls, one with invented file paths. #82568 (closed, 2026-07-30): a background fork reported a result unrelated to its task. #46755 (closed, 2026-04-11): children said files were written when they were not. | Tool description now says "Trust but verify: an agent's summary describes what it intended to do". Result header marks output as the child's words (2.1.277). Notification carries `tool_uses` so zero tool calls is visible. 2.1.273 fixed results lost when usage was missing. Closed by inactivity bot, not by a stated fix, for #67730. |
| Over delegation and cost | #27645 (closed): spawning wastes tokens on tasks done directly. #36726 (closed): a child ran 234 web searches over 45 minutes. #56068 (closed): parallel children inherit full parent context with no cost warning. #68619 (open, 35 comments, 2026-06-15): recursive spawning, 50+ levels reported. | Spawn cap of 200 per session (2.1.212), removed in 2.1.224. Concurrency cap of 20 and default no nesting (2.1.217), depth 3 (2.1.219). `maxTurns` partial marking. Restraint and "do not re-delegate" prompt text (2.1.203, 2.1.215). Per type usage in `/usage` (2.1.149). Tool description rewritten around cost ("A fresh agent costs more than it looks"). |
| Lost context in the brief | Reports in the issue mirrors that children "do not inherit protocol context" (#15993 title via search, not opened). | Fork type (inherits context and cache). Brief writing guidance: "Never delegate understanding". Docs: use main conversation for work that "shares significant context". |
| Permission prompts in background children | Children auto denied before 2.1.186. | 2.1.186 surfaces the prompt in the main session with the child's name. 2.1.234 fixed session scoped answers being dropped. |
| Parent invents results before a background child returns | n/a in my fetch | 2.1.211 "waits for the real completion instead of fabricating results"; "Don't race" paragraph in the prompt. |

I did not open the comment threads of every issue. Search result titles for #15993 and #37530 came from a search engine only and are not verified.

## 12. Summary for a competing design

1. Claude Code's own prompt tells the model not to delegate by default: "When in doubt, don't spawn", with explicit tests (small job, already know the target, verification you can do inline). Its cost model is documented as one extra set of requests per child plus a cold start.
2. The stated reason to delegate is context protection and parallelism, not accuracy. Anthropic's best practices page says a plain handoff does not improve the answer, and a fresh reviewer helps only because it lacks the parent's reasoning.
3. Children get a short system prompt, the delegation message, and (for most types) the user's CLAUDE.md. The read only types drop CLAUDE.md and git status for speed.
4. The fork type exists to remove the brief problem and share the prompt cache. It inherits system prompt, tools, model and history, so the first request is a cache read.
5. Only the final message returns. There is no size limit and no required structure. The harness adds an agent id, usage numbers and an untrusted output header. Resumption is by `SendMessage`, which keeps the full child transcript.
6. Limits that Anthropic added after problems: concurrency 20, nesting depth 3, `maxTurns` with partial marking, a 10 minute stall timeout.
7. The most reported failures are children missing project rules, summaries that claim work that was not done, and runaway spawning. The response was prompt text, notification fields and caps. Nothing found shows an automatic check that a summary matches the child's tool calls.

## Not found

- Dates for changelog versions (the file has none) and a changelog line that explains why forks were added.
- The exact current Task tool description for the interactive parent session with `run_in_background` and `name` text (my schema is the child view; the extraction repository holds templates only).
- Any documented numeric limit on result size returned to the parent.
- Anthropic numbers on accuracy per token for sub agents specifically, beyond the 2025 research system post (90.2%, 4x, 15x). The Opus 4.5 announcement says the model is "very effective at managing a team of subagents" (from search snippet, https://www.anthropic.com/news/claude-opus-4-5, not opened in full).

Cloned data: `<clones>/prompts` and fetched pages in the same folder.
