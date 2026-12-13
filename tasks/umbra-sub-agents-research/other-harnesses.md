# Subagents in other coding harnesses (pi and the rest)

Research for the Umbra sub agent design. Scope: pi in depth, then a survey of Gemini CLI, Qwen Code, Cursor, Amp, Roo Code, Cline, Goose, Crush, OpenHands, GitHub Copilot, Factory Droid, Kiro, Zed, Augment, Kimi, Warp and Cognition. Claude Code, opencode, Hermes Agent and Codex CLI are covered by other reports.

## How to read the labels

- `[SOURCE repo path:line @commit]` means I read that code. Clones are in `<clones>/<name>`. Nothing from them was run.
- `[DOCS url]` is an official documentation page. `[CLAIM url]` is a third party statement or a vendor blog number. `[INFERENCE]` is my own reasoning.
- Web pages were read through a fetch tool that summarizes the page. Where I give a quote from a web page, the fetch tool extracted it. A quote can be shortened. Check anything you intend to print against the live page.
- Source commits: pi-mono a9fdc0f, gemini-cli 1ae374f, qwen-code 2b4c3bed, crush 4699531, goose b87aff2, Roo-Code b867ec9, cline df56020. The clones are shallow, so each is the tip at clone time (December 2026).

## Comparison table

"Fork" means a mode where the child starts from the parent's conversation. "Return" is what the parent model reads back.

| Harness | Delegation tool | Child starts with | Fork mode | Child tools and nesting | Child model | Blocking, parallel, limits | Return to parent | Token or accuracy idea |
|---|---|---|---|---|---|---|---|---|
| pi (example extension) | `subagent` (single, parallel, chain) | Default pi prompt plus the agent file body, and `Task: <text>`; no session | none | Agent file `tools` list; child is a full `pi` process; no nesting guard found | Agent file `model`, else the parent model and thinking level | Blocking; 8 tasks, 4 at a time; no turn or time limit | Final assistant text, 50 KB cap per task | Sample scout on Haiku returns a compressed brief for a planner |
| pi (core) | none by design | n/a | n/a | n/a | n/a | n/a | n/a | Author: gather context in a separate session and keep an artifact |
| Gemini CLI | `agent` with `agent_name` and `prompt` | The prompt plus the agent's own system prompt | none | Per definition; investigator is read only; a child never gets an agent tool | `inherit` or pinned; investigator uses Flash | Blocking; 30 turns and 10 minutes default; 60 second recovery turn | `Subagent 'x' finished. Termination Reason: ... Result: ...` | System prompt tells the parent to delegate to "compress" history |
| Qwen Code | `agent` with `subagent_type` | Prompt only, except `subagent_type: "fork"` | yes: `fork`, `fork_turns`, `fork_tools` | Per definition; depth default 5; forks cannot fork | Per definition (`inherit`, `fast`, id); a fork must keep the parent model | Background by default at top level, `run_in_background: false` blocks; fork cap 200 turns | Final text, 32,000 character cap | Fork reuses the parent's prompt cache; "When NOT to use" list |
| Cursor | Task tool | Clean context | none found | Inherits parent tools; `readonly` option; one level of nesting | `inherit` or a model id | Foreground blocks; `is_background`; no limit stated | Final message | Docs warn five subagents cost about five times the tokens |
| Amp | `Task`, plus `oracle`, `librarian`, `finder` | Own context window, not the conversation | none (handoff starts a new thread) | Task has edit and terminal access; oracle is read only | Task uses the thread's model; oracle a stronger one | Parallel on request; a running child can get new instructions | Final summary | Handoff in place of compaction; finder returns paths and line ranges |
| Roo Code | `new_task` with `mode`, `message` | The `message` only | none | Another mode; parent is paused | Per mode | Sequential; one active task | `attempt_completion` result text, written into the parent | Orchestrator prompt requires a full brief and a summary result |
| Cline | `spawn_agent` (CLI and Desktop) | `systemPrompt` and `task` | none | Built in tools for the mode, no MCP; may spawn its own | Same as the session (inference) | Blocking; 300 second timeout; parallel execution mode | Text, iterations, finish reason, token usage | Usage added to the session total |
| Goose | `delegate` (summon extension) | Instructions, optional recipe, optional context string | resume only | Parent's or listed extensions; no nested delegation | Optional provider and model per call | Blocking; `max_turns` and `GOOSE_SUBAGENT_MAX_TURNS` | The child's result | Roster descriptions cut to 160 characters |
| Crush | `agent` (blocking), `agent_dispatch` (background) | The prompt only | none | `read` (default) or `write`; no nesting | Optional model and reasoning on dispatch | Up to 5 at a time | One text response | Read by default; "keep your own context clean" |
| OpenHands | `TaskToolSet` (DelegateTool retired) | Fresh conversation from `prompt` | resume by task id | Not documented | Same `llm` in examples | Blocking; `tool_concurrency_limit` on the parent | `TaskObservation` (id, type, status, text) | Resumable children |
| GitHub Copilot | `runSubagent` (VS Code), `task` (CLI), `/fleet` | Task and instructions, no history | none | Nesting off by default, depth 5 if enabled | Agent file `model`, cost tier check | Parallel when independent | A result message | Docs say subagents make their own requests |
| Factory Droid | `Task` with `subagent_type` | Fresh context | `resume` | Tool categories; no nesting | `inherit`, pinned id, or `complexity` routing | Several calls in one message; background default | One final report | `complexity` light, medium, heavy picks a model |
| Kiro | `subagent` tool | Isolated conversation | none | Stricter of parent and child permissions | Not found | Parallel; no limit stated | Findings | Not found |
| Zed | `spawn_agent` | The message only | follow up by `session_id` | Not found | Optional `model`, else the configured subagent model | Not found | Final message plus session id | "Do not use this tool for tasks you could accomplish directly with one or two tool calls" |
| Augment (Auggie) | Subagents by name | Own context window | none | Allowlist and denylist; `max_turns` | `model` field, partial names | Parallel | Progress summary | Not found |
| Kimi Code | `Agent` | The task description only | none | `coder`, `explore`, `plan`; nesting is opt in | Not found | Foreground or background | Only the final result | Not found |
| Warp | Orchestration (`/orchestrate`) | Prompt the parent writes | none | One level deep | Per batch | No maximum stated | Final output plus state events | Worktree per agent |
| Devin (Cognition) | Managed Devins; Fast Context; Review | Isolated VM or clean context | "a fork of the full context" for a smart friend | Not found | SWE grep models for search | Parallel VMs | A file list with line ranges for search | See the Cognition section |

## Part 1: pi

### Position of the project

The README states the position in one sentence: "Pi ships with powerful defaults but skips features like sub-agents and plan mode. Ask Pi to build what you want, or install a package that does it your way." [SOURCE pi-mono packages/coding-agent/README.md:19 @a9fdc0f]. The extensions docs list the subagent example as "Spawn sub-agents" using `registerTool` and `exec` [SOURCE packages/coding-agent/docs/extensions.md:3387 @a9fdc0f].

The extension API has an entry for recording model usage that a session's own messages do not carry, "such as a subagent that runs in its own session", with `kind: "subagent"`, so the footer cost and `/session` breakdown count it [SOURCE packages/coding-agent/docs/extensions.md:1703-1708 @a9fdc0f]. The example extension does not use it. Its README says "Child usage is displayed in tool details but is not added to the calling session's usage totals" [SOURCE examples/extensions/subagent/README.md @a9fdc0f].

### Mario Zechner's arguments

Source: "What I learned building an opinionated and minimal coding agent", mariozechner.at, 2025-11-30 [DOCS https://mariozechner.at/posts/2025-11-30-pi-coding-agent/]. Extracted quotes:

- "pi does not have a dedicated sub-agent tool."
- "When Claude Code needs to do something complex, it often spawns a sub-agent to handle part of the task." and "You have zero visibility into what that sub-agent does."
- "Spawning multiple sub-agents to implement various features in parallel is an anti-pattern in my book and doesn't work"
- "I'm not dismissing sub-agents entirely. There are valid use cases." "My most common one is code review." "I tell pi to spawn itself with a code review prompt (via a custom slash command) and it gets the outputs."
- On context gathering: "Using a sub-agent mid-session for context gathering is a sign you didn't plan ahead." "If you need to gather context, do that first in its own session." "Create an artifact that you can later use in a fresh session to give your agent all the context it needs." "That artifact can be useful for the next feature too, and you get full observability and steerability." "models are still poor at finding all the context needed for implementing a new feature or fixing a bug."
- On planning, in the same spirit: "I need observability for planning and I don't get that with Claude Code's plan mode." File based plans "can be shared across sessions, and can be versioned with your code."
- Recommended alternatives: ask pi to run itself through bash, or spawn itself inside tmux "for full observability". The post says "Bash is all you need."
- Size: "pi's system prompt and tool definitions together come in below 1000 tokens."

The post reports a Terminal Bench 2.0 run with Claude Opus 4.5 and five trials per task, "holding its own against agents with far more sophisticated tooling". The scores are only in images, so I have no numbers [DOCS same URL]. I found no later post by him dedicated to subagents. A search surfaced an AI Engineer Europe 2026 talk page and a Pocoo post (lucumr.pocoo.org/2026/1/31/pi) that I did not open. A third party summary says the recommended pattern is tmux instances with full observability [CLAIM search summary, not opened]. A community package `nicobailon/pi-subagents` lists scout, researcher, planner, worker, reviewer, context builder, oracle and delegate agents [CLAIM search listing, not opened].

[INFERENCE] The argument has three parts that can each be tested: the parent cannot watch a child (observability), parallel writers conflict (coordination), and mid session context gathering is a symptom of a missing plan. The first and third are about the human user. For Umbra, which runs unattended evals against pi, observability matters only if Umbra shows child activity in its UI or logs.

### The example extension

Path: `packages/coding-agent/examples/extensions/subagent/` (`index.ts` 1258 lines, `agents.ts` 157 lines, four agent files, three prompt templates) [SOURCE @a9fdc0f].

**Tool description the model sees.** `index.ts:619-626`. It is an array joined with spaces. With the default agent directory the string is 306 characters (computed with `~/.pi/agent/agents` and `.pi/agents`; the real text uses the configured directories). The text is in Appendix A.

**Parameter descriptions** (`index.ts:581-606`): `agent` "Name of the agent to invoke (for single mode)"; `task` "Task to delegate (for single mode)"; `tasks` "Array of {agent, task} for parallel execution"; `chain` "Array of {agent, task} for sequential execution"; `agentScope` 'Which agent directories to use. Default: "user". Use "both" to include project-local agents.'; `confirmProjectAgents` "Prompt before running project-local agents. Default: true."; `cwd` "Working directory for the agent process (single mode)". The list of available agents is not in the tool description. The model learns agent names from the error message `Unknown agent: "x". Available agents: ...` or the "Invalid parameters" message [SOURCE index.ts:380-386, 650-656]. [INFERENCE] The model therefore needs agent names from the system prompt, a prompt template, or the user. That is why the example ships prompt templates (`/implement`, `/scout-and-plan`, `/implement-and-review`) that name the agents.

**Process model.** Each child is a separate `pi` process: `["--mode", "json", "-p", "--no-session"]`, then `--model`, `--thinking` (only when the agent file has no model), `--tools a,b,c` (when the file lists tools), `--append-system-prompt <temp file>` with the agent's Markdown body, and the task as the final argument `Task: <task>` [SOURCE index.ts:389-434]. The child has the default pi system prompt, plus the agent body appended, plus one user message. No parent history is passed and the session is not saved.

**Agent Markdown format.** YAML frontmatter with `name`, `description`, `tools` (comma list), `model`; the body is the system prompt. When `model` is omitted the child uses the parent's model and thinking level [SOURCE README.md, index.ts:390-395]. User agents come from `~/.pi/agent/agents`. Project agents come from `.pi/agents` and load only with `agentScope: "both"` or `"project"`. The tool asks the user to confirm project agents, because they are repository controlled prompts [SOURCE README.md Security Model; test `8261-subagent-project-trust.test.ts`].

**Sample agents** [SOURCE agents/*.md]:
- `scout`: Haiku, tools `read, grep, find, ls, bash`. Prompt: "Your output will be passed to an agent who has NOT seen the files you explored." Output sections: Files Retrieved with exact line ranges, Key Code, Architecture, Start Here.
- `planner`: Sonnet, tools `read, grep, find, ls`. "You must NOT make any changes." Output: Goal, Plan, Files to Modify, New Files, Risks. "Keep the plan concrete. The worker agent will execute it verbatim."
- `reviewer`: Sonnet, read only bash, output sections Critical, Warnings, Suggestions, Summary.
- `worker`: Sonnet, all tools, output Completed, Files Changed, Notes.

**Modes.**
- Single: `{agent, task}`.
- Parallel: `{tasks: [{agent, task, cwd?}]}`. Constants `MAX_PARALLEL_TASKS = 8` and `MAX_CONCURRENCY = 4` [SOURCE index.ts:38-39]. More than 8 tasks returns "Too many parallel tasks" [index.ts:769]. Concurrency is applied through `mapWithConcurrencyLimit` [index.ts:814].
- Chain: sequential steps; `{previous}` in a step's task is replaced by the previous step's output. It stops at the first failing step [README.md].

**What returns to the parent.** Only the last assistant text of the child (`getFinalOutput`). Single and chain output is truncated to 50 KB or 2,000 lines with a notice that the full output stays in the tool details. In parallel mode each task has its own 50 KB cap, so up to about 400 KB for eight tasks. A failed child returns its error, signal, stderr and any assistant output as diagnostics [SOURCE index.ts:180-246; README.md Limitations]. Intermediate tool calls are shown to the human in the UI but are not sent to the parent model.

**Usage reporting.** Each result carries turns, input, output, cache read, cache write, cost and context tokens, shown in the collapsed view as `3 turns ↑in ↓out R W $cost ctx:N model` [SOURCE index.ts:52-71, 356]. It is not added to the parent's totals.

**Limits that do not exist.** I found no maximum turn count, no time limit and no nesting guard. A child is a full pi process, so it could call the tool again if the extension loads in the child [INFERENCE from index.ts:396; I did not trace extension loading in a child process].

**Abort.** Ctrl+C sends SIGTERM and escalates to SIGKILL after five seconds [SOURCE README.md Error Handling].

### What pi means for Umbra's design

[INFERENCE] pi gives Umbra evals a baseline with no delegation in the core. A delegation feature has to beat that baseline on pass rate and on requests per task. pi's own extension returns only final text, starts a whole process per child (startup cost, no shared prompt cache), and has no turn limit. The bar is the author's claim that a good plan artifact and a clean session beat mid session delegation, which no one has measured in the material I read.

## Part 2: survey

### Gemini CLI

- Source: `packages/core/src/agents/` @1ae374f. Docs: `docs/core/subagents.md`, `docs/core/remote-agents.md` [DOCS in repo].
- (a) Tool: one tool named by `AGENT_TOOL_NAME`, class `AgentTool`, with parameters `agent_name` and `prompt`. The docs still say "Subagents are exposed to the main agent as a tool of the same name" [DOCS docs/core/subagents.md]; the code routes through one tool [SOURCE agent-tool.ts]. Description text is in Appendix A. The roster of agents (name and description as XML) is injected into the system prompt, not the tool description [SOURCE prompts/snippets.ts:273-307].
- (b) Context: the child gets only the `prompt` (mapped to the agent's single input key if it has one) and its own system prompt. The `generalist` agent reuses the core system prompt in non interactive mode [SOURCE generalist-agent.ts:40-77]. No fork mode found (searched `agents/` and docs). The parameter text pushes the parent to write a complete brief.
- (c) Tools: a definition lists tools, with wildcards; omitted means all parent tools [DOCS subagents.md:367]. The executor skips any tool of kind Agent when building the child registry, with the comment "We do not allow agents to call other agents" [SOURCE local-executor.ts:206-211]. The investigator has `ls`, `read_file`, `glob`, `grep` only [SOURCE codebase-investigator.ts]. Remote agents use the A2A protocol with an agent card URL, defined in `.gemini/agents/*.md` with `kind: remote` [DOCS remote-agents.md].
- (d) Model: `inherit` by default; frontmatter `model`; `codebase_investigator` uses a Flash preview model when the main model supports modern features, otherwise the default Pro model, temperature 0.1 [SOURCE codebase-investigator.ts]. Overrides go in `settings.json` under `agents.overrides`.
- (e) Blocking. Defaults `DEFAULT_MAX_TURNS = 30`, `DEFAULT_MAX_TIME_MINUTES = 10` [SOURCE types.ts:51,56]. The investigator allows 50 turns and 10 minutes; the generalist 20 turns and 10 minutes. When a limit is hit, one recovery turn of 60 seconds asks the child to call `complete_task` with its best answer [SOURCE local-executor.ts:109, 446]. The system prompt says never to run subagents in one turn when they mutate the same files; parallel only for independent or read only work [SOURCE snippets.ts:294].
- (f) Return: `Subagent '<name>' finished.\nTermination Reason: <reason>\nResult:\n<result>` [SOURCE local-invocation.ts:314-318]. The investigator's result is a JSON report with `SummaryOfFindings`, `ExplorationTrace` and `RelevantLocations` (path, reasoning, key symbols). A child must end with the `complete_task` tool; stopping without it is an error [SOURCE local-executor.ts:375-384].
- (g) Token ideas: the prompt says "Your own context window is your most precious resource... use sub-agents to 'compress' complex or repetitive work" and "the sub-agent's entire execution is consolidated into a single summary in your history" [SOURCE snippets.ts:290-292]. It lists delegation candidates (batch tasks over more than 3 files, high volume output, speculative research) and says "Continue to handle 'surgical' tasks directly" [snippets.ts:296-301]. The child's history is also compressed by `ChatCompressionService` [SOURCE local-executor.ts:32-40, 352].
- (h) Copy: the mandatory completion tool with a structured result, and the recovery turn on limit. Avoid: "You MUST delegate tasks to the sub-agent with the most relevant expertise" [snippets.ts:287] and "the closest relevant sub-agent should still be used even if its expertise is broader than the given task" [snippets.ts:307]. [INFERENCE] Those lines trade tokens for context hygiene without a stated accuracy gain, and I found no Gemini numbers on either.

### Qwen Code

- Source: `packages/core/src/tools/agent/agent.ts` (5,593 lines), `fork-subagent.ts`, `subagents/builtin-agents.ts`, `skills/bundled/agent-delegation/SKILL.md` @2b4c3bed. Docs: `docs/users/features/sub-agents.md`.
- (a) Tool `agent` (display name `Agent`) [SOURCE tools/tool-names.ts:33,129]. Parameters: `description` (3 to 5 words), `prompt`, `subagent_type`, `fork_turns`, `fork_tools`, `fork_profile`, `run_in_background`, `isolation: "worktree"`, `working_dir`, `model` [SOURCE agent.ts:923-1000]. Full description text is in Appendix B. Its first line, used by the deferred tool catalog, is "Delegate complex, independent work to specialized agents for explicit parallel requests or broad codebase research that clearly needs more than 3 searches." [SOURCE agent.ts:786-787].
- (b) Regular subagents "start without parent conversation history". `subagent_type: "fork"` inherits the whole conversation or the last N real user turns. "Forks are cheap because they share your prompt cache. Don't set `model` on a fork — a different model can't reuse the parent's cache." [SOURCE agent.ts:1147]. A fork's system prompt is "You are a forked worker process. Follow the directive in the conversation history. Execute tasks directly using available tools. Do not spawn sub-agents." [SOURCE fork-subagent.ts:33-34]. The fork keeps the `agent` tool in its declarations for byte identical cache prefixes, so a recursion guard (an AsyncLocalStorage marker) rejects nested forks instead [SOURCE fork-subagent.ts:46-58]. `fork_tools` limits execution while the declarations stay unchanged.
- (c) Tools: per definition (`tools`, `disallowedTools`); a regular subagent never gets `ask_user_question`. Nesting depth default 5, hard limit 100 [SOURCE config/subagent-limits.ts:8,10]. Nested launches are foreground only. `isolation: "worktree"` runs the child in a temporary git worktree, cleaned up when nothing changed; otherwise the path and branch are returned.
- (d) Frontmatter `model`: `inherit`, omitted, `fast` (the configured `fastModel`, falls back to inherit), a model id, or `authType:modelId` [DOCS docs/users/features/sub-agents.md:246-291]. A per call `model: "small"` or `"high"` is also accepted [DOCS same file:343].
- (e) Top level regular subagents run in the background by default (`agents.defaultBackground`, default true); `run_in_background: false` blocks and returns inline. Headless forks always run in the background. Fork cap `FORK_DEFAULT_MAX_TURNS = 200` [SOURCE fork-subagent.ts:44]. Output cap `AGENT_TOOL_MAX_OUTPUT_CHARS = 32_000` [SOURCE agent.ts:790]. A background agent can be messaged (`send_message`), listed (`list_agents`) and resumed.
- (f) Return: the child's final report; background results arrive as a completion notification in a later turn. The default `general-purpose` prompt asks for "a concise report... the result and key evidence, files changed, verification performed and its outcome, and remaining issues or blockers" [SOURCE builtin-agents.ts].
- (g) Token and accuracy ideas. The description carries a "When NOT to use" list (read a known file, grep a class name, search within 2 or 3 files), "Delegate only concrete, bounded tasks that can run independently", "Keep immediate critical-path work local when your next action depends on it", "Do not duplicate work between the parent and subagents" and "Treat the agent's output as evidence, not as automatically correct". It tells the parent not to peek at a background agent's output file ("pulls the agent's tool noise into your context"), not to guess results, and not to relaunch. Prompt writing craft was moved out of the always present description into a bundled `agent-delegation` skill because "the tool's description is paid for on every turn of every session" [SOURCE skills/agent-delegation-skill.ts:5-10]. The skill says "Never delegate understanding" and "Terse command-style prompts produce shallow, generic work" [SOURCE skills/bundled/agent-delegation/SKILL.md].
- Qwen model tuning: not found. I searched `subagents/`, `tools/agent/` and the agent docs for model names and found none. The built in `Explore` and `general-purpose` prompts are close copies of the Claude Code ones (for example "Agent threads always have their cwd reset between bash calls") [SOURCE builtin-agents.ts]. [INFERENCE] There is no evidence that Qwen Code's delegation text was tuned on Qwen models. The only lever for a weaker model is the `fast` model setting.
- (h) Copy: the fork with `fork_turns`, the rule that a fork must not change the model so the cache prefix is reused, and the "When NOT to use" list. Avoid: the description is about 7,300 characters of template text before the agent roster is added, paid on every request. Qwen itself moved part of it into a skill for that reason.

### Cursor

- Docs access note: `cursor.com/docs/subagents`, `/docs/agent/subagents` and the `.md` variants all returned a 308 redirect to `https://docs.grok.com/build/agents-window/subagents`. That page describes the "Grok Build" Agents Window but uses `.cursor/agents/` paths and the `cursor-agent` CLI. I could not tell from the fetch whether Cursor's docs now sit on another product's host. The next lines are [DOCS docs.grok.com page reached through the Cursor URL]. Verify identity before quoting them as Cursor facts. The forum thread "Cursor 2.4: Subagents" and search snippets agree on the same fields [CLAIM https://forum.cursor.com/t/cursor-2-4-subagents/149403].
- (a) The parent calls a Task tool, several in one message for parallel runs. Built in: Explore and Browser. The page does not list a bash subagent.
- (b) "Subagents start with a clean context." No history, so the parent must include relevant information in the prompt. No fork mode found.
- (c) Subagents inherit all parent tools, including MCP; `readonly: true` blocks file edits and state changing shell commands. "The main agent and its direct subagents can launch subagents, but a subagent launched by another subagent can't launch further ones."
- (d) `model: inherit` (default) or a model id such as `composer-2.5[fast=false]`. Forum threads report custom subagents running on the parent's model, and a staff reply calls that intentional for custom models [CLAIM forum search results]. In the 2.4 announcement built in subagents could not be given a model ("not today").
- (e) Foreground blocks; background (`is_background: true`) returns immediately. No numeric parallel limit stated.
- (f) A final message; on failure an error status and the parent can retry or resume.
- (g) "Intermediate output stays in the subagent, and the parent only sees the final summary." Cost warning: "Running five subagents in parallel uses roughly five times the tokens of a single agent."
- (h) Copy the cost warning into the tool guidance. Avoid a schema field that the harness may ignore: the forum shows a model setting that did not take effect.

**Cursor long running multi agent posts.**
- "Scaling long-running autonomous coding" (Wilson Lin) [DOCS https://cursor.com/blog/scaling-agents]: a flat structure failed ("agents became risk-averse. They avoided difficult tasks and made small, safe changes instead"); shared file locking meant "twenty agents would slow down to the effective throughput of two or three". The fix was roles: planners "continuously explore the codebase and create tasks" and "can spawn sub-planners"; workers "pick up tasks and focus entirely on completing them" and "don't coordinate with other workers or worry about the big picture"; "a judge agent determined whether to continue, then the next iteration would start fresh". "We now use the model best suited for each role rather than one universal model" ("GPT-5.2 is a better planner than GPT-5.1-Codex"). Reported scale: over 1 million lines in 1,000 files for a browser project, "trillions of tokens". No dollar figures and no accuracy numbers.
- "Towards self driving codebases" [DOCS https://cursor.com/blog/self-driving-codebases]: root planner, recursive sub planners, workers that "work on their own copy of the repo", and a handoff report with "not just what was done, but important notes, concerns, deviations, findings". Peak of "~1,000 commits per hour across 10M tool calls over a period of one week". "Constraints are more effective than instructions." No token totals.
- [INFERENCE] This is a throughput design for runs of days. It does not bear on a single interactive task of minutes, where Umbra's accuracy per token goal applies.

### Amp (Sourcegraph, now Amp Inc.)

- (a) Docs: "Amp can hand focused work to a subagent with the Task tool. A Task subagent runs the same model and reasoning effort as your thread, in its own context window." It "has skills for read-only roles" (search code, research another repository by cloning it, review, plan) [DOCS https://ampcode.com/docs/tools]. "Amp decides on its own when to use a subagent, and you can also ask for one." Separate tools: `oracle` (plugin, read only review and advice, model set by a constant in the plugin file), `librarian` (clones repositories to `/tmp` and explains them), `finder` (workspace search returning files and line ranges) [DOCS https://ampcode.com/docs/models-and-subagents]. The manual page did not carry the subagent text when fetched; it points to "Models & Subagents".
- (b) "Subagents start with the main agent's instructions, not the full conversation." "Each subagent has its own context window." No fork.
- (c) The Task subagent has file editing and terminal access. "They work in isolation, so they can't communicate with each other." The page does not describe nesting; the oracle "hands searches to finder and librarian".
- (d) Task: same model as the thread. Oracle: a stronger model. The 2025 announcement says o3, later GPT-5 [DOCS https://ampcode.com/news/oracle]; a 2026 third party overview says GPT-5.5 [CLAIM search listing]. The announcement says o3 is "slightly slower" and "slightly more expensive" than the main model, and that the oracle is not heavily promoted in the system prompt "to avoid unnecessarily increasing costs", so users ask for it explicitly.
- (e) Parallel when asked: "split independent work across several subagents". A running subagent can receive new instructions at once. "When a Task subagent's context fills up, Amp compacts it the same way it compacts a thread."
- (f) "The main agent receives their final summary rather than monitoring their step-by-step work."
- (g) Handoff [DOCS https://ampcode.com/news/handoff, 2025-10-23]: compaction "replaces what's in the context window with a summary" and "encourages long, meandering threads". Handoff starts a new thread: "Instead of summarizing a thread, you're extracting from it what matters for your next task." You state the goal, Amp drafts a starting prompt and a list of relevant files, and you can edit them. No numbers published. Sourcegraph's Code Finder post [CLAIM https://sourcegraph.com/blog/code-finder-fast-code-search-for-agents]: "finished more than twice as fast" as local search, "cost up to 40% less than the agent calling our MCP tools, at comparable result quality", and it "returns the matching file paths and line ranges with a short note on what each one does". No model named, no accuracy percentage.
- (h) Copy: a search subagent that returns paths, line ranges and a one line note instead of prose; handoff as an alternative to compaction (a goal directed extract the user can edit). Avoid: a heavy model called implicitly without cost guidance.

### Roo Code (and Kilo Code)

- Source @b867ec9: `src/core/tools/NewTaskTool.ts`, `src/core/prompts/tools/native-tools/new_task.ts` and `attempt_completion.ts`, `packages/types/src/mode.ts:216-225`, `src/core/webview/ClineProvider.ts:2918-3080`. Kilo Code is a Roo and Cline fork; I did not read its source (not found, not cloned).
- (a) `new_task` with `mode`, `message` and optional `todos`. The description: "Create a new task instance in the chosen mode using your provided message and initial todo list (if required). CRITICAL: This tool MUST be called alone. Do NOT call this tool alongside other tools in the same message turn. If you need to gather information before delegating, use other tools in a separate turn first, then call new_task by itself in the next turn." [SOURCE new_task.ts:3-5].
- (b) The child receives the `message` as its first user message. The Orchestrator mode instruction requires the message to include "All necessary context from the parent task or previous subtasks required to complete the work", "A clearly defined scope", "An explicit statement that the subtask should *only* perform the work outlined in these instructions", an instruction to finish with `attempt_completion`, and "that these specific instructions supersede any conflicting general instructions the subtask's mode might have" [SOURCE mode.ts:225]. No fork.
- (c) The child is a normal Roo task in another mode (code, debug, architect, custom). The parent is paused: `delegateParentAndOpenChild` opens the child as "the sole active task" [SOURCE NewTaskTool.ts]. It is sequential by construction. Approval is requested for the delegation.
- (d) Per mode. I did not verify model selection per mode in source.
- (e) Blocking by pause. No parallel. No turn limit found in this path.
- (f) The child calls `attempt_completion` with a `result` string. `reopenParentFromDelegation` then reopens the parent and writes `Subtask <id> completed.\n\nResult:\n<result>` into the parent's history [SOURCE ClineProvider.ts:2992-3030]. The orchestrator prompt says the summary "will be the source of truth used to keep track of what was completed".
- (g) Context isolation is the stated purpose ("Use subtasks to maintain clarity"). No numbers.
- (h) Copy: the result is one required string produced by a dedicated completion tool, so the handoff is explicit. Avoid: a full session swap (heavy in UI and storage) and no parallelism.

### Cline

- Source @df56020: `sdk/packages/core/src/extensions/tools/team/spawn-agent-tool.ts`, `sdk/packages/core/src/runtime/host/local/spawn-tool.ts`; docs `docs/features/subagents.mdx`, `.agents/skills/cline-sdk/references/multi-agent/REFERENCE.md`.
- (a) `spawn_agent`. Description: "Spawn a sub-agent with custom instructions for a specialized task. Waits for the sub-agent to finish and returns its result before your next step." Input has `systemPrompt` and `task` [SOURCE spawn-agent-tool.ts:123 and the execute body]. The SDK also exposes `start_subagent` (background), `message_subagent`, `handoff_to_agent` and `submit_and_exit` when `enableSpawnAgent` is set [DOCS reference/multi-agent].
- (b) The child gets the parent's chosen system prompt and the task. No history, no fork.
- (c) "In Act mode it can read and edit files and run commands. In Plan mode it has no tools for editing files... It doesn't get MCP tools." "A subagent can start subagents of its own." "Approving the `spawn_agent` call approves everything the subagent then does" [DOCS docs/features/subagents.mdx]. Available in the CLI and Desktop, not in the VS Code or JetBrains extensions.
- (d) The child config comes from the session's config provider [INFERENCE from `configProvider` in spawn-agent-tool.ts; I did not trace it].
- (e) Blocking, `executionMode: "parallel"` so several calls in one turn run together, `timeoutMs: 300000`, `retryable: false` [SOURCE spawn-agent-tool.ts, end of `createSpawnAgentTool`].
- (f) `{ text, iterations, finishReason, usage: { inputTokens, outputTokens } }` [SOURCE spawn-agent-tool.ts, execute body]. The docs say "Their token use and cost are added to the session's total."
- (g) "For small, focused tasks where you already know which files to look at, subagents add unnecessary overhead." Listed uses: onboarding, cross cutting investigation, pre edit research.
- Changelog items: legacy subagents were replaced by the native `use_subagents` tool; `use_subagents` was added to the system prompt only for GLM, Hermes and XS models; subagents were temporarily disabled in VS Code while the SDK backed version stabilized; "Improve subagent context compaction logic" [SOURCE CHANGELOG.md:669, 884, 1014, 1168].
- (h) Copy: return iterations, finish reason and token usage to the parent. Avoid: approval of the call covering everything the child does, which Cline's own docs call out.

### Goose

- Source @b87aff2: `crates/goose/src/agents/platform_extensions/summon.rs` (2,989 lines), `subagent_handler.rs`, `subagent_task_config.rs`; docs `documentation/docs/mcp/summon-mcp.md`.
- (a) `delegate` and `load` tools in the summon extension. The `delegate` description starts "Delegate a task to a subagent that runs independently with its own context." It lists four modes: ad hoc `instructions`, source based (a recipe, subrecipe or agent file), combined, and resume. Then: "Effective Delegation: Delegates know only instructions + source content. Delegates cannot coordinate. Same-file work = conflicts. You get a delegate's result back once it finishes. Research (read-only): delegates explore and report back. Work (writes): partition files strictly - no two delegates touch the same file." [SOURCE summon.rs, `create_delegate_tool`]. The roster of named subagents goes into the extension instructions with each description cut to 160 characters (`SUBAGENT_DESCRIPTION_BUDGET`) [SOURCE summon.rs:35, 370]. `load` reads a source into the parent's own context instead of running it.
- (b) The child knows instructions plus the source, plus an optional `context` string injected into the child's system prompt for "background information, file contents, or constraints". "A completed delegate can be resumed with `instructions` holding a follow-up; it keeps its earlier context." No fork of the parent conversation.
- (c) Optional `extensions` list; otherwise the recipe's extensions or the parent's. "Delegated tasks cannot spawn further delegations" [SOURCE summon.rs, `handle_delegate`]. The working directory must be inside the parent's.
- (d) Optional `provider`, `model`, `temperature` per call.
- (e) Blocking: "`delegate` waits for the subagent to finish and returns its result" [DOCS summon-mcp.md:109]. `max_turns` parameter, else the recipe setting, else `GOOSE_SUBAGENT_MAX_TURNS`, else the default turn limit [SOURCE summon.rs:1430-1437]. Docs mention parallel read only research; I found no numeric cap.
- (f) The child's final result. Child sessions are saved with a parent session id.
- (g) Not found beyond the 160 character roster budget.
- (h) Copy: `load` versus `delegate` as two verbs (read the instructions into my context, or run them in a child) and the per call model override. Avoid: four modes in one tool, which enlarges the schema.

### Crush (Charm)

- Source @4699531: `internal/agent/templates/agent_tool.md`, `agent_dispatch_tool.md`, `agentic_fetch.md`, `task.md.tpl`, `agent_tool.go`, `agentic_fetch_tool.go`.
- (a) `agent` (blocking) and `agent_dispatch` (background; returns a name at once and the result arrives later as a `<subagent-report>` message), plus `agent_send`, `agent_status`, `agent_stop`. Full text of `agent_tool.md` (1,629 bytes) is in Appendix C. `agentic_fetch` is a web fetch and search done by a child agent on the small model: "Slower and costlier than fetch; use fetch for raw content or API responses." [SOURCE agentic_fetch.md; agentic_fetch_tool.go:169]. Long calls move to the background and return a label.
- (b) "Each call is independent: subagents cannot see your conversation, each other, or anything you did not put in the prompt. Write the prompt as a standalone brief." No fork.
- (c) `access` is `read` (default: glob, grep, ls, view, bash, LSP) or `write` (adds editing tools). "Either way the subagent cannot launch further subagents." The child's system prompt is `task.md.tpl`.
- (d) `agent_dispatch` takes optional `model`, `provider` and `reasoning`; the override persists for follow ups. `agentic_fetch` uses the small model.
- (e) "Emit several agent calls in one message and they run concurrently (up to 5 at a time)." "The call does not return until the subagent finishes." I did not find a turn cap.
- (f) "You get one text response back per call and cannot reply to it or ask a follow-up." The child prompt: "Your final message is the entire deliverable. The parent agent has none of your context, so state findings in full rather than referring to what you saw"; "Match the length of the answer to the task. A lookup deserves a line"; "Report only what you verified. If the task asked for something you could not determine, say so instead of filling the gap"; file paths must be absolute [SOURCE task.md.tpl].
- (g) The description names both purposes: fan out, and "Keep your own context clean... which extends how long this session runs before it needs compaction."
- (h) Copy: read only default with an explicit `write` switch, the "up to 5 at a time" statement in the tool text, the child rules in `task.md.tpl`, and one `access` parameter in place of agent types. This is the closest to a minimal design with real text behind it.

### OpenHands

- Docs: `docs.openhands.dev/sdk/guides/task-tool-set` and `agent-delegation` [DOCS]. I did not clone the SDK; a GitHub directory listing of the delegate tool showed `definition.py` and `visualizer.py` only.
- (a) `TaskToolSet` with `prompt`, optional `subagent_type` (default `"default"`), `description` (3 to 5 words) and `resume` (a task id). The TaskToolSet guide says its example "uses TaskToolSet, not the retired DelegateTool"; the agent delegation page still documents `DelegateTool` (spawn then delegate commands for parallel work). The docs are inconsistent on its status. A search summary says sub agents sit behind an `enable_sub_agents` setting that defaults to off [CLAIM search summary of arXiv 2609.00006, not opened].
- (b) "Each call creates a fresh sub-agent and conversation." Skills and `system_message_suffix` come from the registered factory. Resume reloads the saved conversation.
- (c) Not documented (examples use `tools=[]`); a built in `bash` subagent exists via `register_builtins_agents()`.
- (d) Each factory receives an `llm`; examples pass the same one.
- (e) "Each task call blocks until its sub-agent finishes." Concurrency is the parent's `tool_concurrency_limit` (example 2). No turn or time limit documented.
- (f) `TaskObservation`: `task_id`, `subagent`, `status` (`completed` or `error`), `text`.
- Position: "Don't Sleep on Single-agent Systems" [DOCS https://www.openhands.dev/blog/dont-sleep-on-single-agent-systems]: "Multi-agent systems typically pass information between multiple agents, but this can be a source of information loss"; passing only summaries "often results in loss of important contextual information"; "Because these agents are completely separate, the verifier would not have access to the tools necessary to do its job." Multi agent is justified when "one agent has access to privileged information" or agents act for different people. A secondary listing dates the post October 2026 [CLAIM digg.com summary]; I could not confirm the date.
- (h) Copy: task ids with resume, and a status field that separates an error from an empty result.

### GitHub Copilot

- Docs: VS Code subagents [DOCS https://code.visualstudio.com/docs/agents/subagents], `/fleet` [DOCS https://docs.github.com/en/copilot/concepts/agents/copilot-cli/fleet], `/delegate` [DOCS https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/delegate-tasks-to-cca].
- (a) VS Code Local harness: tool `agent/runSubagent` ("Run Subagent"), enabled under Configure Tools; a coordinator custom agent needs the `agent` tool and can restrict workers with an `agents` frontmatter list. Copilot harness and CLI: a native `task` tool. `/fleet`: the main agent splits the prompt into subtasks and runs subagents in parallel "where possible". `/delegate [PROMPT]` is not a subagent call. It hands the session to the cloud coding agent, which works on a new branch and opens a draft pull request (the CLI offers to commit unstaged changes as a checkpoint first) [CLAIM search summary of the docs].
- (b) "Local subagents receive the delegated task and applicable instructions, not the main conversation history." Invocations are stateless.
- (c) Custom agent files declare `tools`. "Local disables subagents invoking other subagents by default"; the setting `chat.subagents.allowInvocationsFromSubagents` allows nesting "up to a maximum depth of five".
- (d) An explicit model on the call beats the agent file `model`, which beats the caller's model. Requested models are checked against the main model's cost tier, with no automatic fallback. A search snippet says subagents use a low cost model by default [CLAIM search summary, not in the pages I read].
- (e) No numeric parallel limit. The docs advise delegating in parallel "only when the tasks don't depend on each other's results". `/fleet` page: "If your request is inherently sequential, using `/fleet` may not provide any benefit."
- (f) "returns a result to the main agent"; no schema.
- (g) Subagents "make their own model requests, so a smaller main context doesn't necessarily reduce total usage or cost" (VS Code docs), and "Using `/fleet` in a prompt may therefore cause more GitHub AI Credits to be consumed" (fleet docs). `chat.subagents.showCreditUsage` shows credits per subagent.
- (h) Copy: show per subagent usage in the UI. Avoid: assuming a smaller parent context means lower cost, which Copilot's own docs deny.

### Factory Droid

- Docs [DOCS https://docs.factory.com/cli/configuration/custom-droids] (docs.factory.ai redirects there).
- (a) The `Task` tool with required `subagent_type`, `description`, `prompt`; optional `image_paths`, `complexity` (`light`, `medium`, `heavy`), `resume`. Custom droids are Markdown with YAML frontmatter in `.factory/droids/` or `~/.factory/droids/`.
- (b) "Each subagent runs in a fresh context window." The parent's AGENTS.md is loaded; `AskUser` is disabled. `resume` continues a session.
- (c) `tools` can be omitted (all), a category (`read-only`, `edit`, `execute`, `web`, `mcp`) or a list. "Subagents cannot spawn subagents, and the Task tool is unavailable to them."
- (d) `model`: `inherit` (default) or a pinned public or custom id; `reasoningEffort` is ignored when inheriting. With `inherit` and a `complexity` tier, the tier maps to a model through routing set in `/settings`. A pinned model that is unavailable tries `modelFallbacks`, else the Task call errors.
- (e) Several Task calls in one message run concurrently; direct Task calls run in the background by default (foreground inside a Missions worker). `TaskOutput` reads results, `TaskStop` stops one.
- (f) One final report; a background launch returns a `task_id`.
- (h) Copy: the parent states `complexity` and routing picks the model, so cheap models take routine work without the parent naming a model.

### Kiro CLI

- Docs [DOCS https://kiro.dev/docs/custom-agents/subagents/]. (a) A `subagent` tool; an orchestrator agent must list `subagent` in its `tools`. The main agent picks by matching the task to each agent's `description` (about 80 characters). (b) Isolated conversation; steering files, MCP servers and permissions config are shared. (c) A default subagent has the parent's tools; a custom agent uses only its own `tools` and `permissions`; the stricter of the parent policy and the child policy applies. (e) Parallel; no limit stated; with workflows disabled the main agent waits for all subagents. Task graphs are fixed before execution and review loops cap at 1 to 10 iterations. (f) Findings return to the main agent for aggregation. Nesting and model: not found on the page.

### Zed

- Source: the Zed file `crates/agent/src/tools/spawn_agent_tool.rs`, fetched with `curl` for reading only (untrusted text, not run). It is not a git clone, so there is no commit label: [SOURCE raw.githubusercontent.com/zed-industries/zed/main/crates/agent/src/tools/spawn_agent_tool.rs, fetched 2026-12-13, saved at `<scratch>/scratchpad/web/zed-spawn.rs`]. The Zed agent panel docs I read do not mention subagents; they cover parallel threads.
- The struct level doc comment is the tool description (2,653 characters; [INFERENCE] the schema generator publishes it as the description, as is usual for this tool pattern). Full text is in Appendix D. Key lines: "An agent does not see your conversation history. Include all relevant context", "Do not use this tool for tasks you could accomplish directly with one or two tool calls", "Avoid issuing multiple delegate calls for the same unresolved subproblem", "For code-edit subtasks, decompose work so each delegated task has a disjoint write set", "You will receive only the agent's final message as output."
- Input: `label`, `message`, optional `session_id` (continue a session; send "only a short, direct message"), optional `model` (exact id from `list_agents_and_models`; "Omit `model` to use the user's configured subagent model, or the parent model when no subagent model is configured"). Output JSON `{session_id, output}` or `{session_id, error}`.
- Copy: a user configurable subagent model setting, and follow ups by session id that say only the new message.

### Augment (Auggie CLI)

- Docs [DOCS https://docs.augmentcode.com/cli/subagents.md]. Markdown files in `~/.augment/agents/` or `./.augment/agents/`; built in `general-purpose`, `explore`, `plan`. Frontmatter fields (all optional): `name`, `description`, `color`, `model`, `thinking`, `tools`, `disabled_tools`, `max_turns`, `replace_system_prompt`, `skills`, `disable_skills`, `disable_rules`, `isolation`, `run_in_background`, `enabled`. `model` accepts partial names such as "sonnet". With neither `tools` nor `disabled_tools`, the child gets all of the main agent's tools. "Subagents run in parallel with other subagents." "Subagents have their own context window independent from the main agent." The page says a progress summary shows in the main thread. Return format and nesting: not found on the page.

### Kimi Code CLI

- Docs [DOCS https://moonshotai.github.io/kimi-code/en/customization/agents]. The dispatch tool is `Agent`. Built in types: `coder` (default, most tools), `explore` (read only), `plan` (no shell). "It can only see the task description explicitly passed by the main Agent." Background runs return results automatically; a finished instance can be called again. "only the final result appears in the main Agent's context." Built in types cannot dispatch further subagents, and custom agents "inherit the built-in delegation allowlist (`coder`, `explore`, `plan`) by default, so their chains also end. Deeper chains require an explicit `subagents` allowlist." The page says a custom agent body should state that its final message is the whole handoff. Model and limits: not found. Older search snippets disagreed about nesting, so check the version.

### Warp

- Docs [DOCS https://docs.warp.dev/platform/orchestration.md]. A parent starts children after `/orchestrate` or `/plan` approval. "Children don't inherit the parent's conversation." "Orchestration is one level deep. A child cannot spawn its own children." Model, harness and environment are approved once per batch. Child states: `INPROGRESS`, `SUCCEEDED`, `FAILED`, `BLOCKED`, `ERROR`, `CANCELLED`. A finished child wakes up when the parent messages it again. Agents on the same host need separate git worktrees. No maximum stated. Parents and children may use different harnesses (Claude Code or Codex).

### Cognition and Devin

- "Don't Build Multi-Agents" (Walden Yan, June 2025) [DOCS https://cognition.com/blog/dont-build-multi-agents]. Principles: "Share context, and share full agent traces, not just individual messages" and "Actions carry implicit decisions, and conflicting decisions carry bad results". Example: a Flappy Bird clone split in two, one subagent builds a Mario style background, the other a bird that "doesn't look like a game asset", so "the final agent is left with the undesirable task of combining these two miscommunications". "it is evident that in 2025, running multiple agents in collaboration only results in fragile systems." Recommendation: "just use a single-threaded linear agent", with a compression model for very long tasks ("a new LLM model whose key purpose is to compress a history of actions & conversation... you might even consider fine-tuning a smaller model"). On Claude Code: "the subtask agent is usually only tasked with answering a question, not writing any code", "a purposefully simple approach".
- "Multi-Agents: What's Actually Working" (2026-04-22) revises it [DOCS https://cognition.com/blog/multi-agents-working, quotes via fetch tool; date from a search summary]. A narrower set works: "writes stay single-threaded" and other agents "contribute intelligence rather than actions"; "most multi-agent setups in the world are limited to 'readonly' subagents". A review agent works best "when the coding and review agents do not share any context beforehand" ("only look at the diff"); "Devin Review catches an average of 2 bugs per PR, of which roughly 58% are severe". A "smart friend" tool lets a smaller primary model call a stronger one, where "a reasonable 80/20 solution is to just share a fork of the full context", and doing it well "is still an open problem, and we think it's a training one". Unstructured swarms are "mostly a distraction". A manager pattern ("map-reduce-and-manage") exists. Managed Devins (2026-03-19): Devin delegates large tasks to managed Devins, each in its own isolated VM in parallel [CLAIM blog listing via search].
- SWE-grep and Fast Context [DOCS https://cognition.com/blog/swe-grep]. A fast, RL trained retrieval model used as a subagent: "8 parallel tool calls" per turn within 4 serial turns, against "10-20 serial turns" for agentic search; SWE-grep-mini over 2,800 tokens per second and SWE-grep over 650, against Haiku 4.5 at 140 (served on Cerebras); weighted F1 (beta 0.5, favoring precision) is "matching or outperforming" frontier models, with the scores only in charts I could not read; trajectories were "spending >60% of their first turn just retrieving context"; polluting the main context was "more detrimental than leaving some context out". Output is "a list of files with line ranges, not a free-form summary", which the authors say makes it verifiable. Windsurf documents Fast Context as up to 20x faster than agentic search [CLAIM search snippet, docs.windsurf.com not opened]. Tools are a restricted set (grep, read, glob).
- [INFERENCE] The two Cognition posts agree on one design: delegate reading, not writing, and return pointers (file and line ranges) that the parent verifies itself.

## Patterns across the harnesses

[INFERENCE throughout this section, built from the sections above.]

1. Context for the child. Every harness except Qwen Code starts the child with only the brief. Qwen Code, Cognition's "smart friend" and Amp's handoff are the designs where context transfers by copying history. Qwen is the only one that implements it as a tool mode with a turn window and a cache rule.
2. Result shape. The common return is the child's final text. Gemini requires a structured completion tool; Roo requires `attempt_completion`; Cline returns text plus iterations and token counts; Cognition and Sourcegraph return paths and line ranges for search.
3. Nesting. Gemini, Crush, Factory, Warp, Goose and Kimi (default) forbid it; Cursor allows one level; Qwen and Copilot allow up to 5 on request; Cline allows it.
4. Writes. Gemini, Goose, Zed, Crush and Qwen tell the parent to give parallel writers disjoint file sets. Crush makes writes an explicit `access: write` choice with `read` as the default.
5. Cost statements. Only Cursor, GitHub Copilot and Cline say in their docs that subagents can raise total usage or that small tasks are not worth delegating. Qwen, Zed and Crush put the same advice in the text the model sees.
6. Evidence. None of the harnesses I read publishes a measurement of accuracy or total tokens with and without subagents. The numbers I found are for a specific search model (Cognition), a specific search subagent (Sourcegraph, "up to 40% less" cost than an MCP tool agent), or a long run (Cursor). pi's author gives an argument and a benchmark run of pi without subagents. An Umbra measurement of delegation against no delegation would be new information.

## Ideas worth copying

- Crush: `access` read or write with read as default, "up to 5 at a time" written in the tool text, and the child prompt rules (final message is the whole deliverable, match the length to the task, report only what you verified, absolute paths).
- Qwen Code: a fork type with a turn window and a rule to keep the model unchanged so the parent's prompt cache is reused; a "When NOT to use" list; prompt writing craft moved out of the always present tool text. On llama.cpp the cache rule would map to reusing the server's prompt cache slot [INFERENCE; I did not check how Umbra's server handles slots].
- Gemini CLI: a mandatory completion tool with a schema, one recovery turn when a limit is reached, and defaults of 30 turns and 10 minutes.
- Sourcegraph and Cognition: a search child that returns file and line ranges with a note, which the parent can verify by reading.
- Zed: do not delegate anything a few tool calls can do; follow ups by session id say only the new message.
- Cline: return iterations, finish reason and token usage to the parent so it can learn what the call cost.
- Factory: the parent states `complexity`, routing picks the model.

## Ideas to avoid

- A prompt that orders delegation whenever a description matches (Gemini). It raises token use without evidence of an accuracy gain.
- A large always present tool description (Qwen's is about 7,300 characters of template before the agent roster; Qwen moved prompt craft into a skill to save per turn tokens). [INFERENCE] For a local model with a small context window this cost recurs on every request.
- A tool schema that promises a per subagent model the harness may ignore (Cursor forum reports).
- Approval of the spawn covering all later actions (Cline) when the child can write.
- Unbounded children: pi's example has no turn cap, no time cap and no nesting guard.

## Not found

- Qwen Code behavior tuned for Qwen models: not found (searched `subagents/`, `tools/agent/`, docs).
- Kilo Code subagent source: not read.
- Kiro nesting and model, Augment return format and nesting, Kimi model and limits, Zed nesting and limits, Copilot CLI `task` tool description text: not found on the pages read.
- Cursor docs under a Cursor host: the URL redirected to another host (see the Cursor section).
- Amp `handoff` and `finder` on the docs pages I fetched (I used the news posts); a "painter" subagent: not on the pages I read.
- Any later post by Mario Zechner on subagents: not found (one web search; opened only the November 2025 post).
- Accuracy numbers for subagent runs against no subagent runs from any harness: not found.

## Appendix: verbatim tool texts

### Appendix A. pi `subagent` and Gemini CLI `agent`

pi `subagent` description (examples/extensions/subagent/index.ts:619-626 @a9fdc0f), 306 characters with default paths:

```
Delegate tasks to specialized subagents with isolated context. Modes: single (agent + task), parallel (tasks array), chain (sequential with {previous} placeholder). Default agent scope is "user" (from ~/.pi/agent/agents). To enable project-local agents in .pi/agents, set agentScope: "both" (or "project").
```

Gemini CLI `agent` tool (packages/core/src/agents/agent-tool.ts, constructor @1ae374f). Tool description, 62 characters:

```
Invoke a subagent to perform a specific task or investigation.
```

Parameter `agent_name`, 30 characters: `Name of the subagent to invoke`. Parameter `prompt`, 194 characters:

```
The COMPLETE query to send the subagent. MUST be comprehensive and detailed. Include all context, background, questions, and expected output format. Do NOT send brief or incomplete instructions.
```

Agent descriptions that reach the model through the system prompt roster [SOURCE generalist-agent.ts:24-31, codebase-investigator.ts:62-66]. `generalist` (the tail varies by approval mode):

```
A general-purpose AI agent with access to all tools. Highly recommended for tasks that are turn-intensive or involve processing large amounts of data. Use this to keep the main session history lean and efficient. Excellent for: batch refactoring/error fixing across multiple files, running commands with high-volume output, and speculative investigations.
```

`codebase_investigator`:

```
The specialized tool for codebase analysis, architectural mapping, and understanding system-wide dependencies. Invoke this tool for tasks like vague requests, bug root-cause analysis, system refactoring, comprehensive feature implementation or to answer questions about the codebase that require investigation. It returns a structured report with key file paths, symbols, and actionable architectural insights.
```

### Appendix B. Qwen Code `agent` tool description

Template text from `packages/core/src/tools/agent/agent.ts` lines 1101-1149 @2b4c3bed, copied by a command. It is 7,269 characters (49 lines) with the `${...}` placeholders unexpanded. At run time `${AGENT_DESCRIPTION_FIRST_LINE}` (the sentence quoted in the Qwen section), the roster of agent types, tool names, the optional team and todo sections and the delegation section are substituted.

```
    const baseDescription = `${AGENT_DESCRIPTION_FIRST_LINE}
The Agent tool launches specialized agents (subprocesses) that autonomously handle complex tasks. Each agent type has specific capabilities and tools available to it.

Available agent types and the tools they have access to:
${subagentDescriptions}

When using the Agent tool, specify a subagent_type to select which agent type to use. If omitted, the general-purpose agent is used. Top-level regular subagents use \`agents.defaultBackground\` unless the call or definition overrides it: \`true\` runs in the background with completion notifications; \`false\` waits and returns the result inline. A fork (\`subagent_type: "fork"\`) inherits the parent conversation context. A background fork's result arrives through a completion notification. Forks inherit the full parent conversation by default; set \`fork_turns\` to a positive integer string to limit inheritance to that many recent real user turns. Set \`fork_tools\` to restrict which of the still-visible parent tools the fork may execute, or \`fork_profile\` to load the same restriction from a project profile.

When NOT to use the Agent tool:
- If you want to read a specific file path, use the ${ToolNames.READ_FILE} tool or the ${ToolNames.GLOB} tool instead of the ${ToolNames.AGENT} tool, to find the match more quickly
- If you are searching for a specific class definition like "class Foo", use the ${ToolNames.GREP} tool instead, to find the match more quickly
- If you are searching for code within a specific file or set of 2-3 files, use the ${ToolNames.READ_FILE} tool instead of the ${ToolNames.AGENT} tool, to find the match more quickly
- Other tasks that are not related to the agent descriptions above

${teamGuidance}

Usage notes:
- Always include a short description (3-5 words) summarizing what the agent will do
${todoGuidance}- Delegate only concrete, bounded tasks that can run independently.
- Keep immediate critical-path work local when your next action depends on it.
- Do not duplicate work between the parent and subagents.
- Run agents concurrently only when their tasks are independent. For code changes, give concurrent agents disjoint write scopes; launch them in a single message with multiple tool uses.
- A background agent reports its result through a completion notification in a later turn. A foreground regular agent returns its result inline. Agent results are not visible to the user, so relay the relevant outcome in your response.
- While background agents run, continue meaningful non-overlapping work. Wait for an agent only when its result blocks the next required step.
- Reuse an existing background agent for related follow-up work instead of launching a duplicate: call ${ToolNames.LIST_AGENTS} to inspect the current roster, then call ${ToolNames.SEND_MESSAGE} with its \`task_id\`. Running agents receive the message at the next tool-round boundary; paused agents resume with it as their first continuation instruction; completed agents continue on their resident runtime when available and otherwise revive from their retained transcript. If the task is no longer retained or cannot be resumed or revived, launch a new agent.
- Regular subagents and named teammates start without parent conversation history. Only fork agents accept \`fork_turns\`, \`fork_tools\`, and \`fork_profile\`; omit \`fork_turns\` for the full conversation and omit both restriction parameters to allow every inherited tool except \`${ToolNames.ASK_USER_QUESTION}\`. Regular subagents do not receive that tool either.
- Treat the agent's output as evidence, not as automatically correct. Verify factual claims, review code changes, and run relevant checks before integrating or relaying the result.
- If the agent description mentions that it should be used proactively, then you should try your best to use it without the user having to ask for it first. Use your judgement.
- If the user asks for agents "in parallel", group independent launches in a single message with multiple Agent tool use content blocks. Do not parallelize overlapping code changes.
- For top-level regular subagents, explicit \`run_in_background\` overrides definition \`background\`, which overrides \`agents.defaultBackground\` (\`true\`: background, \`false\`: foreground; default: \`true\`). Set \`run_in_background: false\` when the current turn must wait for the result before continuing. Nested agent launches run in the foreground and return to their direct parent; an explicit \`run_in_background: true\` request is rejected because nested agents cannot receive background completion notifications. Unnamed caller-owned \`working_dir\` launches run in the foreground: an explicit \`run_in_background: true\` request is rejected, while a configured background default (\`background: true\` in a subagent definition) is rejected at the top level and downgraded to the foreground for nested launches${teammateWorktreeTail}
- You can optionally set \`isolation: "worktree"\` to run the agent in a temporary git worktree, giving it an isolated copy of the repository. The worktree is automatically cleaned up if the agent makes no changes; if changes are made, the worktree path and branch are returned in the result so you can review or merge them.

## Working with background agents

${rosterDiscovery}**Don't peek.** Do not read or tail a background agent's output file while it runs. You get a completion notification; trust it. Reading the transcript mid-flight pulls the agent's tool noise into your context, which defeats the point of delegating.

**Don't race.** After launching a background agent, you know nothing about what it found. Never fabricate or predict its results in any format — not as prose, summary, or structured output. The notification arrives as a user-role message in a later turn; it is never something you write yourself. If the user asks a follow-up before the notification lands, tell them the agent is still running — give status, not a guess.

**Don't relaunch.** A notification that has not arrived means the agent is still running, not that it was lost. Do not start a replacement agent for the same task; the result arrives under the original task_id. Use ${ToolNames.LIST_AGENTS} to check the roster and ${ToolNames.SEND_MESSAGE} to redirect a running agent.

## When to fork

A fork (\`subagent_type: "fork"\`) inherits your full context by default. Set \`fork_turns\` to a positive integer string only when a bounded recent window is sufficient. A background fork reports its result through a completion notification; set \`run_in_background: true\` in interactive sessions when you need that result. Headless forks always use this background path. Omitting \`subagent_type\` does NOT fork.

Choose a fork when the task needs substantial context from the parent conversation. Use a regular subagent when a fresh prompt provides enough context.

Forks are cheap because they share your prompt cache. Don't set \`model\` on a fork — a different model can't reuse the parent's cache. Pass a short \`name\` (one or two words, lowercase) so the user can track the fork.

The background-agent rules above apply to background forks unchanged.${delegationSection ? `\n\n${delegationSection}` : ''}
```

### Appendix C. Crush `agent` tool description

File `internal/agent/templates/agent_tool.md` @4699531, 1,629 bytes.

```
Launch a subagent that works in its own context window and reports back a single result.

Use this to:
- Fan out independent work. Emit several agent calls in one message and they run concurrently (up to 5 at a time). Reviewing several aspects of a change, searching several subsystems, or checking several hypotheses are all a good fit.
- Keep your own context clean. A subagent can read a large amount of material and hand back only the conclusion, which extends how long this session runs before it needs compaction.

Set `access` to choose how much the subagent can do:
- `read` (the default) gives it glob, grep, ls, view, bash, and the LSP tools. It can inspect and run things but cannot change files. Use it for review, search, and investigation.
- `write` adds the editing tools, so it can carry out a change end to end. Use it when the task is a self-contained piece of work you want done rather than described. Give it a scope it will not collide with, since parallel write subagents editing the same files will clobber each other.

Either way the subagent cannot launch further subagents.

Each call is independent: subagents cannot see your conversation, each other, or anything you did not put in the prompt. Write the prompt as a standalone brief. Say what to examine, what to do, and what shape the answer should take. State the scope explicitly, since two subagents given overlapping scopes will duplicate each other's work.

You get one text response back per call and cannot reply to it or ask a follow-up. The call does not return until the subagent finishes. If the work needs a conversation, do it yourself.
```

### Appendix D. Zed `spawn_agent` doc comment

Struct level doc comment in `spawn_agent_tool.rs` (2,653 characters, `///` prefixes removed).

```
Spawn a sub-agent for a well-scoped task.

### Designing delegated subtasks
- An agent does not see your conversation history. Include all relevant context (file paths, requirements, constraints) in the message.
- Subtasks must be concrete, well-defined, and self-contained.
- Delegated subtasks must materially advance the main task.
- Do not duplicate work between your work and delegated subtasks.
- Do not use this tool for tasks you could accomplish directly with one or two tool calls. For example, don't ask the agent to read a single file and return the contents, you can do this yourself.
- When you delegate work, focus on coordinating and synthesizing results instead of duplicating the same work yourself.
- Avoid issuing multiple delegate calls for the same unresolved subproblem unless the new delegated task is genuinely different and necessary.
- Narrow the delegated ask to the concrete output you need next.
- For code-edit subtasks, decompose work so each delegated task has a disjoint write set.
- When sending a follow-up using an existing agent session_id, the agent already has the context from the previous turn. Send only a short, direct message. Do NOT repeat the original task or context.

### Parallel delegation patterns
- Run multiple independent information-seeking subtasks in parallel when you have distinct questions that can be answered independently.
- Split implementation into disjoint codebase slices and spawn multiple agents for them in parallel when the write scopes do not overlap.
- When a plan has multiple independent steps, prefer delegating those steps in parallel rather than serializing them unnecessarily.
- Reuse the returned session_id when you want to follow up on the same delegated subproblem instead of creating a duplicate session.

### Model selection
- When the user requests a particular model or asks you to choose based on cost or capability, call `list_agents_and_models` first, then pass the exact `models[].id` from the native Zed agent entry (`is_native: true`) in `model`.
- Omit `model` to use the user's configured subagent model, or the parent model when no subagent model is configured.
- Do not silently choose a different model when an explicit model is unavailable unless the user allowed fallback.
- A resumed session keeps its existing model, so `model` cannot be combined with `session_id`.

### Output
- You will receive only the agent's final message as output.
- Successful calls return a session_id that you can use for follow-up messages.
- Error results may also include a session_id if a session was already created.
```
