# Umbra sub agents: research, design, evals and hill climb plan (task-3420)

Status: design only. Nothing in Umbra was changed. The build is a separate ticket, task-3430, filed in status `wait`.

## 1. Introduction

Umbra runs one conversation for one session. Every file the model reads and every command output stays in that conversation until compaction removes it. Claude Code, opencode, Hermes Agent, Codex CLI and most other harnesses can also run part of a task in a second conversation, called a sub agent, and return only a report. Umbra cannot. `docs/feature-comparison.md` lists sub agents as "no", and the documented substitute is to run a second `umbra` from a command.

This document has four parts. Section 3 is what the research found: nine harnesses read from source or official documentation, seventeen frameworks, the published measurements, and the prompt cache rules of the servers Umbra talks to. Sections 5 to 7 are a design for Umbra. Section 8 is an eval tier that measures sub agents with hidden verifiers and no model as judge. Section 9 is the hill climb, which starts with measurements before any feature code.

The design in one paragraph. There is one new tool, `task`. A sub agent, called the child, runs Umbra's own loop on its own message list. The child starts from a copy of the parent's conversation (the inherited context) or from a new conversation (the fresh context). Umbra chooses between the two from what the model server's prompt cache does, because the prompt cache decides what a child costs. The child's report returns with facts Umbra observed itself: the lines of every place the report cites, the files the child changed, and the return codes of the commands the child ran after its last change. The setting is off by default and becomes a default only when the goals in section 2 are measured as met.

### Words used in this document

| Word | Meaning |
|---|---|
| Parent | The agent whose model called `task` |
| Child | The sub agent: a second run of the agent loop with its own message list |
| Inherited context | The child's message list starts as a copy of the parent's message list |
| Fresh context | The child's message list starts with the system message and one message that Umbra writes |
| Fork point | The last message the parent and a child with the inherited context have in common |
| Brief | The text the child gets about its task: the `prompt` argument, plus what Umbra adds |
| Report | The child's last reply, the one with no tool call |
| Result | The tool result the parent's model reads: the report plus what Umbra adds |

## 2. Goals and non goals

### The measured goals

All numbers are on the held out test split of the new `delegation` tier (section 8) unless the row says otherwise. "On" is `agents.enabled = true` and "off" is the same build with `agents.enabled = false`.

| # | Goal | Measure | Limit |
|---|---|---|---|
| G1 | More passes where a second context should help | Groups `search`, `bulk`, `logs` and `parts`, local model, 5 reps: pass rate on against off, paired bootstrap over tasks | The 95% interval of the difference is above zero |
| G2 | Fewer tokens for the same work | The same cells: prompt tokens per passed task, and uncached prompt tokens plus completion tokens per passed task. On Haiku 5.5: cost per passed task | Each is lower than off by more than the band of two off runs |
| G3 | No harm to ordinary work | The 61 task suite, 3 reps, on against off. Group `small`, 5 reps | No row of the 61 task scorecard worse than its band. In `small`: pass rate inside the band, requests per passed task not higher beyond the band, and a child in at most 10% of cells |
| G4 | No cost when unused | The first request of a session, and a session whose model never calls `task` | The first request is at most 200 tokens larger. Every later request has the same bytes as the build before, apart from the tool definition. The cache hit rate on the 61 task suite is inside its band |
| G5 | At least equal to the leading harnesses on the local model | Test split, 5 reps, Umbra on against opencode, Hermes Agent and pi, each as shipped, same model, same proxy: pass rate and prompt tokens per passed task | Against each agent both rows read "Umbra" or "tie, Umbra ahead", and no group reads the other agent |
| G6 | At least equal to Claude Code | Test split, 5 reps, Haiku 5.5, Umbra on against Claude Code as shipped: pass rate and cost per passed task | The same rule |
| G7 | A report can be checked against facts | Groups `decoy` and `coupled`: pass rate on against off. Scripted tests of the result (section 11) | Pass rate inside the band or better. Every scripted test passes |
| G8 | The loop stays correct | Scripted scenarios: interrupt, limits, resume, confirm mode, hooks, the read only guard, depth | All pass on Windows, WSL and macOS |

These numbers are proposals. Jason can change any of them on the implementation ticket before the hill climb starts. Once the climb starts, the goals are the only end. Finishing the experiment list with a goal unmet is not completion.

### The rule for the default

| Outcome | What ships |
|---|---|
| G1 and G2 met, with G3, G4, G7 and G8 | `agents.enabled = true` by default |
| One of G1 and G2 met, the other inside its band, with G3, G4, G7 and G8 | The setting stays off. Jason decides with the numbers |
| Neither G1 nor G2 met after the stall rule of section 9 | The setting stays off, or the code is removed the way the `plan` tool was. The numbers go in `evals/LEDGER.md` and `evals/STATUS.md` |
| G5 or G6 unmet | Does not block the default. The row is published as it reads, and the climb continues on it until the stall rule ends it |

### Non goals

- Changing any Umbra default in the first build.
- Children that run in the background, children that run at the same time, and messages between agents. Section 10 gives the reasons. Children that only read, running at the same time on a server with several request slots, are a later phase.
- Children that start children. The depth is 1.
- Agent teams, role pipelines (planner, coder, tester, reviewer) and one worktree for each child. The measurements in section 3.3 are against them for coding work.
- A stronger model as an adviser to the main model. It can be built on the same child mechanism, and it is a separate ticket after this one is measured.
- A todo list tool, web search, or any other new tool.

## 3. What the research found

The eleven reports with every citation, file path and quoted prompt are in `tasks/umbra-sub-agents-research/` (section 14).

### 3.1 What the leading harnesses do

Read from source at the commits named in the reports, except Claude Code, which is closed and was read from its documentation, its changelog and the prompts it sent to the research agent.

| | Claude Code 2.1.34x | opencode 2.5 | Hermes Agent | Codex CLI | Qwen Code | pi 1.x |
|---|---|---|---|---|---|---|
| Tool | `Agent` | `subagent` | `delegate_task` | `spawn_agent` and `wait_agent` | `agent` | none in the core. An example extension starts a `pi` process for each child |
| The child starts with | The prompt. The `fork` type copies the conversation and reads the parent's prompt cache | The prompt | `goal` and `context` strings | The prompt. The v2 tools copy the conversation by default | The prompt. The `fork` type copies the conversation | The prompt |
| What returns | The last message, with no size limit, and usage numbers | The last message | The last message, cut to 24,000 characters or half of the parent's free context, with sizes of the tool calls, tokens and cost | The last message, with no size limit | The last message, cut at 32,000 characters | The last message, cut at 50 KB |
| Check of the report | None. The tool text says "Trust but verify" | None | An optional JSON schema | None | None | None |
| Depth and children at once | 3 and 20 | 2, no limit found | 1 and 10. A run with one prompt may start 2 children in total | 1 and 6 with the v1 tools | 5 | 8 tasks, 4 at once |
| Size of the tool text on every request | 2,169 characters, plus about 4,000 for the agent list | 701 | 2,019, plus 1,672 for the parameters | 3,794, plus about 2,000 for the roles | about 7,300 | 306 |
| What the model is told about when | "When in doubt, don't spawn" | GPT and Kimi models are told not to delegate unless asked | A "DO NOT USE FOR" list | "Do not spawn sub-agents unless the user ... explicitly ask" | A "When NOT to use" list | The author's position: gather context in its own session and keep a file |

Three facts decide much of the design.

- **Every harness returns the child's own words and checks none of them.** Claude Code issue 67730 reports 6 of about 15 children returning full reports after zero tool calls, one with file paths that do not exist. The response was the sentence "Trust but verify" in the tool text and a tool call count in the result. Hermes Agent's own review of a run with 1,393 children found 1,703 public names and 126 test definitions dropped from the code. A later check found them.
- **Several harnesses added a mode that copies the parent's conversation.** Claude Code added the `fork` type and made it the default in 2.1.302. Codex's v2 tools copy the conversation by default and keep the copied part identical byte for byte so the prompt cache is read. Qwen Code, Letta, Mastra and Deep Agents have the same mode. The stated reasons are the same in each: a child that starts from a prompt lacks what the parent knows, and a copy reads the parent's prompt cache.
- **Several harnesses now tell the model not to delegate.** Codex allows a spawn only when the person or the project's instructions ask for one. Hermes Agent limits a run with one prompt to 2 children, because in its benchmark runs most children were started to review the parent's own work, and each one read the repository again. opencode and Deep Agents have separate text for each model family, because some models delegate too much and others never do.

### 3.2 What is measured

| Finding | Source | Strength |
|---|---|---|
| With the same token budget, an orchestrator with workers does worse than one agent on coding: SWE-bench Verified 3.1% lower, Terminal Bench 19.2% lower. It does 80.8% better on a finance task that splits into independent parts, and 50.3% worse on a task whose steps depend on each other. The orchestrator used 27.7 turns against 7.2 | Kim et al., arXiv 2512.08296, 260 configurations | A controlled experiment. The coding rows have small samples |
| The gain from more agents turns negative once one agent passes about 45% of a benchmark | The same paper | A regression over six benchmarks |
| Systems with several agents use 3 to 15 times the tokens of one agent | Two posts by Anthropic | Vendor statements |
| Replacing old tool output with a placeholder gives the same solve rate as a summary written by a model, at about half the cost of keeping everything. Summaries made runs up to 15% longer | Lindenbauer et al., arXiv 2508.21433, SWE-bench Verified, 500 instances, five model settings | A controlled experiment. Umbra's mask pass is this method |
| A branch inside one agent that is removed when it ends, with only its summary kept, beats a summary agent by 3.0 points on SWE-bench Verified when the model is trained for it, and by 0.4 points when the model is only prompted | Sun et al., arXiv 2510.11967 | A controlled experiment by the method's authors |
| A search child helps. Cognition's uses at most 4 turns and returns files and line ranges, with no prose. Morph reports 2.1 to 3.7 points more on SWE-bench Pro and 15.6% lower cost with its own | Cognition and Morph | Vendor numbers with no variance |
| Open weight models delegate too seldom or too often, depending on the prompt. One model does not delegate in 8.9% of the cases where it should, and delegates in 64.9% of the cases where it should not. For another the two numbers are 50.5% and 16.8%. More than half of the tasks that went from pass to fail did so through a failed delegation | MS-Eval, arXiv 2610.22869 | A benchmark paper. No coding harness in it |
| A reviewer that has not seen the author's reasoning finds real defects | Anthropic and Cognition | Vendor statements. Hermes Agent measured the opposite cost: review children in benchmark runs were waste |
| No harness publishes pass rates or token totals with and without its sub agents | All eleven reports | A measurement by Umbra would be new information |

### 3.3 What the prompt cache does when two conversations take turns

A child is a second conversation on the same model server. What the server keeps decides the cost.

| Server | A fresh child runs, then the parent continues | A child with the inherited context runs, then the parent continues |
|---|---|---|
| llama.cpp `llama-server`, defaults at commit 261cd49 (4 slots, one shared cache, 8,192 MiB of prompt cache in host memory) | The parent's state is copied to host memory and restored when at least 25% of the stored prompt matches. The cost is a memory copy | The child reads only its new tokens. The parent returns to the fork point |
| llama.cpp with `-np 1 --cache-ram 0`, which is how the "Llama.cpp Server" service on the PC runs | The parent's cache is replaced. The parent reads its whole conversation again | The child reads only its new tokens. The parent keeps everything up to the fork point |
| A hybrid or recurrent model on llama.cpp (Qwen4 35B A3B is hybrid) | As above | The server can return only to a checkpoint at or before the fork point. With no such checkpoint it reads the conversation again |
| NInfer a075674, by its help text | It keeps 2 private continuations, 4 shared prefixes and 8 states in host memory. Not measured | Not measured |
| Anthropic API | The parent's entry stays for 5 minutes after its last read | The child reads the parent's entry when the tools, the system text and the thinking settings are identical. A read costs 0.1 of the input price or less |
| OpenAI and servers of that kind | The parent's entry stays for minutes to hours | The child's request extends the parent's, so the shared part is read from the cache |

### 3.4 What follows for Umbra

1. **A second context is a way to keep output out of the main conversation.** The measurements do not support it as a way to get better code from the same tokens. It saves tokens when the work reads much more than the parent needs to keep, and when the parent still has many requests to make afterwards.
2. **The default answer is to do the work in the main conversation.** The tool text says so, and limits in code enforce it, because the local model cannot be relied on to judge it.
3. **Facts pass between parent and child word for word.** To the child: the person's own request, the project's instruction files, and the parent's conversation where the cache makes that free. To the parent: the lines of the files the child points at, and what Umbra saw the child do. No surveyed harness does the second.
4. **The harness knows what a child costs and the model does not.** Umbra picks the child's context from the server's cache behavior.
5. **One writer, depth 1, limits shared with the parent.**
6. **Nothing becomes a default before it is measured**, which is how memory, hooks and plan mode were handled.

## 4. Problem statement

**Reading fills the conversation.** On the 61 task suite with the local model, Umbra 1.0.0 uses 31,558 uncached prompt tokens and 10,317 completion tokens for each passed task (`evals/STATUS.md`). The first request is 2,027 tokens. So about 74% of what enters the conversation after the first request is command output, or text the server had to read again after a compaction. The model's own words are the other 26%.

**Long tasks outgrow the window, and compaction costs cache hits and can remove facts.** On the plan tier's configuration migration, Umbra compacts 4 to 8 times in each run of about 93 requests. The cache hit rate on the five requests after a compaction is 72.4% against 88.6% overall, because a mask pass rewrites earlier messages. A masked output is gone from the model's view whether or not the model still needs a fact from it. The compaction tier passes 83.3%, the lowest category after the hard tier.

**Requests cost more as the conversation grows.** Each request sends the whole conversation. On the plan tier Umbra needs 40.8 to 49.7 requests for each passed task against pi's 29.8, and every one of those requests carries every earlier output.

**The failures that remain are misread requirements.** `evals/STATUS.md` says the failing hard tier cells are mostly the model reading a requirement its own way. Three checks that ask the same conversation to look again fixed 7, 11 and 16 of 48 replays. A reader that has not seen the author's reasoning has not been tried.

**People who come from other harnesses expect the feature.** Three of the four other harnesses in `docs/feature-comparison.md` have it. Today's substitute, `umbra -q -t "<task>" --exit-immediately` run as a command, shares no limits with the session, cannot ask for confirmation, shows nothing of what it does, and returns at most 10,000 characters cut in the middle.

**What Umbra has that the others lack.** Umbra's first request is 2,027 tokens against about 19,000 for Claude Code, so a child that starts fresh is cheap. Every command result already lists the files the command changed (`environment.change_summary`) and its return code. Those two facts make a checked result possible with no extra model call.

## 5. Architecture overview

```mermaid
flowchart TD
    A["Model reply with a task call"] --> B["agent_service: execute_untimed, new task arm"]
    B --> C["task_tool_service: check the arguments, pick the agent, pick the context"]
    C --> D{"Context"}
    D -- inherited --> E["Copy the parent's messages, add the results of this reply's earlier calls, add the directive"]
    D -- fresh --> F["The parent's system message, then a brief with the person's request"]
    E --> G["child_agent_service: a second Agent, driven with run_turn"]
    F --> G
    G --> H["A provider of its own, same model and settings"]
    G --> I["The parent's environment, hooks and events, lent for the call"]
    G --> J["A journal file of its own"]
    G --> K["task_result_service: report, excerpts, observed facts"]
    K --> L["One tool result in the parent's conversation"]
```

The child is a second `Agent` value. The loop is not entered twice on one `Agent`, because `step` and `execute_actions` hold `&mut self` while a tool call runs. The ACP server already runs several `Agent` values in one process through `start_turn_limits`, `run_turn` and `end_turn`, and the child uses the same three calls.

```mermaid
sequenceDiagram
    participant PM as Model, parent conversation
    participant PA as Parent Agent
    participant CA as Child Agent
    participant S as Model server
    PM->>PA: reply A with task(agent, prompt)
    PA->>PA: pre_tool_use hooks, confirm prompt
    PA->>CA: messages = parent messages + A + directive
    loop child steps, up to the child's step limit
        CA->>S: request with the same tools and system text
        S-->>CA: reply, the shared part read from the cache
        CA->>CA: commands run in the parent's shell
    end
    CA-->>PA: status, report, stats, files changed, commands run
    PA->>PA: build the result: report, excerpts, observed facts
    PA->>S: next request = parent messages + A + result
    Note over PA,S: No message of the child is in this request
```

## 6. Components and interfaces

### 6.1 The `task` tool

`task` is a built in tool of the `umbra` server, like `edit` and `tool_search`. It is offered when `agents.enabled` is true, the run is in tool mode, and `finish = "reply"`.

```json
{
  "name": "task",
  "description": "Runs a sub task in a separate context and returns only its report. Use it for work that reads far more than you need to keep: a search across many files, a long log, or one item of a long list. Do a lookup or a change that takes a few commands yourself. The result also holds the lines of each place the report cites and the files the sub task changed.",
  "input_schema": {
    "type": "object",
    "properties": {
      "prompt": { "type": "string", "description": "What to find or do, and what to report back" },
      "agent": { "type": "string", "enum": ["explore", "general"], "description": "explore (the default) reads and searches and changes nothing. It starts with a copy of this conversation. general may change files. It starts with a copy of this conversation." }
    },
    "required": ["prompt"]
  }
}
```

- The sentence about what each agent starts with is written from the session's context choice (section 6.3), so the model is told the truth about what the child knows. With a fresh context the sentence is "It starts with only your prompt and the person's request, so name the files and the limits it needs."
- The definition is about 190 tokens. It is built once for a session and never changes during it, because the tool list is the start of every cached prompt.
- A call with an unknown key is refused with the key's name and the words "put the instructions in `prompt`". Deep Agents added this check after models put the real instructions under a key they made up. A `prompt` under 20 characters is refused with "Say what to find or do, and what to report back." An unknown `agent` is refused with the list of names.
- The wording is the first experiment of the hill climb (H1). The text is in a template, so an experiment changes text and no code.

### 6.2 Agents

| Agent | May change files | Step limit | Report asks for |
|---|---|---|---|
| `explore` | No | 20 | The answer first. Each place the parent must read as `path:line` or `path:start-end`, at most 8. No pasted code. What was checked and what was not |
| `general` | Yes | 40 | What changed and why. The command that checks the change and its result. What is left undone |

A third agent, `review`, is started by Umbra and never by the model. It exists only in experiment H10 (section 9).

Agents a person defines are a later phase. The format is a Markdown file in `.umbra/agents/` or `~/.umbra/agents/`, found the way skills are found, with the fields `name`, `description`, `access` (`read` or `write`), `context`, `model`, `effort` and `steps`, and the body as extra instructions for the child. Each one adds a line to the `agent` description, so the first request grows by the length of each `description`. The files of other harnesses, such as `.claude/agents`, are not read, because their `tools` lists name tools Umbra does not have.

### 6.3 The context a child starts with, and how Umbra chooses

A child costs different amounts on different servers. `C` is the parent's prompt in tokens when it calls `task`, `k` is the number of requests the child makes, `g` is the tokens each child step adds, `r` is the size of the result, and `M` is the number of requests the parent makes afterwards.

| | Work done in the main conversation | Child with the inherited context | Child with a fresh context |
|---|---|---|---|
| Prompt tokens while the work runs | `k x C` plus the growth | The same, plus the directive | `k x 2,500` plus the growth |
| Tokens that stay in the parent afterwards | `k x g`, sent again on each of `M` requests | `r`, sent again on each of `M` requests | `r`, sent again on each of `M` requests |
| Tokens the parent's model writes | None | A short prompt | A brief that is complete on its own |
| Tokens read again when the parent continues | None | `r`. On a server that cannot return to the fork point, also `C` | `r`. On a server that keeps one conversation, also `C` |
| What the child does not know | Nothing | Nothing | Whatever the brief leaves out |

The saving is `M x (k x g - r)` prompt tokens and fewer compactions. It is paid for with one more request from the parent, the directive and the report.

On the Anthropic API a cached token costs 0.1 of an input token and a written token 5 times an input token. With `C` = 50,000 and `k` = 15, the inherited context costs 75,000 input tokens' worth of cache reads that a fresh context does not, against a brief of about 300 written tokens. A fresh context is cheaper for a search there. On a local server that keeps one conversation, cached tokens cost nothing and a fresh context costs `C` uncached tokens on return. With `C` = 30,000 that is about the uncached tokens of a whole passed task today.

So Umbra chooses the context for the session, from the provider:

| The server keeps the parent's cache while another conversation runs | `explore` | `general` |
|---|---|---|
| No, or not known. This is the default for a server on this machine | Inherited | Inherited |
| Yes. This is the default for the `anthropic` kind and for a server of the `openai` kind that is not on this machine | Fresh | Inherited |

- `general` keeps the inherited context everywhere, because a child that changes files needs the decisions the parent has already made.
- A child with a model of its own always has a fresh context, because another model cannot read this model's cache.
- `providers.<name>.cache_keeps = "one"` or `"many"` sets the answer for a server. `agents.context = "inherit"` or `"fresh"` overrides the table for every agent, which is how the experiments compare them.
- Umbra checks the choice at run time. On the parent's first request after a child, it compares the cached tokens the server reports with the size of the parent's prompt before the child. When less than half was cached, the result of the next `task` call ends with one line: "This server read the whole conversation again after the last sub task (N tokens). Use `task` only for work that reads more than that." The fact is recorded in `info.sub_agents` of the trajectory.

### 6.4 The child's first messages

**Inherited context.** While action `i` of reply `A` runs, the parent's list ends with `A`, and no result of `A` is in it yet. The child's list is:

1. every message of the parent, copied with its `extra` object, because both providers build request bytes from `extra` (reasoning text, the usage numbers the reasoning floor reads, the Anthropic content blocks);
2. the real result of each call of `A` before `i`, rendered by the same function `push_observations` uses, so the bytes match what the parent will append later;
3. the directive, as the tool result of call `i`;
4. for each call of `A` after `i`, the result "Not run yet. This call runs after the sub task ends."

The directive, about 150 tokens:

```text
Sub task started. You are now the sub agent for this call, working from a copy of the conversation above.
Do only this task: {prompt}
{read only line, for explore: Do not change any file. A command that writes is refused.}
Do not call task. You cannot ask the person anything. If something is unclear, choose the most reasonable reading and say so in the report.
When the task is done, reply with no tool call. That reply is your report. It is all the main agent keeps: every command and output from here on is removed from its conversation.
Report: {the agent's report line from section 6.2}
```

The tool list and the system message are the parent's, byte for byte. A `task`, `recall` or `remember` call inside a child is refused when it runs: "Not available in a sub task. Do the task yourself." Removing a tool from the list would change the start of the prompt, and neither the Anthropic cache nor a local server's cache would match.

**Fresh context.** The child's list is the parent's system message, byte for byte, and one user message:

```text
<sub_task>
You are a sub agent of Umbra. The main agent gave you one task and sees only your final reply.
{read only line}
Do not call task. You cannot ask the person anything. If something is unclear, choose the most reasonable reading and say so in the report.
{The shell is in <folder>. Only when the shell is below the working directory.}
</sub_task>
<request_from_the_person>
Background only. Do not do this request. Do only the task below.
{the person's messages of this turn, word for word, at most 4,000 characters}
</request_from_the_person>
<task>
{prompt}
</task>
<report>
Reply with no tool call when the task is done. {the agent's report line}
</report>
```

The system message holds the project's instruction files, the skills list and the facts about the machine, so a fresh child follows the same project rules as the parent. Children that lack the project's rules are among the most reported sub agent problems in Claude Code. The person's own words are passed to the child unchanged, so that a limit the person stated, such as a file that must not change, does not depend on the parent repeating it. `agents.brief_request = false` leaves that block out (experiment H5).

### 6.5 Running the child

`child_agent_service` builds a second `Agent` from `AgentParts` and drives it with `start_turn_limits` and `run_turn`. It never calls `run` or `close`.

| Part | The child gets | Why |
|---|---|---|
| Provider | A new one from `create_provider`, with the parent's current config, including a level set with `/effort` | A provider is `&mut` and held by the parent during the call. The same thinking settings keep the cached part identical |
| Environment | The parent's, moved in for the call and moved back | The child continues in the parent's shell, the change list stays current, and a Docker run keeps one container |
| Hooks | The parent's `HookRunner`, moved in and back | A guard hook must also apply inside a child. Payloads of a child's tool calls get an `agent` field with the child's number and agent name |
| Events | A wrapper around the parent's events object | The front end draws the child's commands under the `task` call (section 6.11) |
| Interaction | `Interaction::for_child`: it can ask for confirmation, and it never shows the follow up prompt, the comment prompt or the limits prompt | Confirm mode applies inside a child |
| MCP manager | A clone of the `Arc` | Shared servers. The child never closes it |
| Tools | The parent's `Vec<ToolSpec>` and callable list, copied. The child does not rebuild them | Identical request bytes |
| Config | A clone with `memory.enabled = false`, `finish_check = false`, `requirement_check = "off"`, the child's limits, and the parent's resolved context window | No memory block, no notes pass and no turn end check inside a child. No second query for the window |
| Template vars | A clone | The directive tells the child that nobody can answer a question |
| Journal | A file of its own (section 6.10) | The parent's journal holds what the parent's model saw |

A switch on the child `Agent` makes `step` skip `publish_state`, `apply_control_requests`, `show_status`, the session index and the title request, which belong to the parent's session.

**Calls of one reply run in order, as they do today.** A reply with two `task` calls runs the first child, then the second, and the second child's copy holds the first one's result.

### 6.6 The result

The result is text in the `output` field of an ordinary tool result. This is the result of an `explore` child:

```text
sub agent: explore, done, 9 commands (1 failed), 41 s
report (the sub agent's own account):
The retry delay is computed in next_delay. It doubles from base_ms and is capped by max_ms, but the cap is applied before the jitter is added, so a delay can exceed max_ms by up to 20%. src/net/retry.rs:118-141 is the function and src/net/retry.rs:162 is the only caller. Not checked: the Windows build of the timer.
excerpts (copied from the files by Umbra):
--- src/net/retry.rs:118-141
<the 24 lines of the file>
--- src/net/retry.rs:162
<the line>
changed: none
```

And the last lines of a `general` child's result:

```text
changed: M src/net/retry.rs (4 lines at 131), A tests/test_retry_cap.py
after the last change: `python -m pytest tests/test_retry_cap.py -q` returned 1
```

| Part | Who writes it | Rule |
|---|---|---|
| First line | Umbra | Agent, status, commands run and how many failed, time. The status is `done`, `step limit`, `interrupted`, `model error`, `format errors`, `time limit` or `stopped` |
| `report` | The child | At most `agents.report_chars` characters, 2,400 by default. A longer report keeps its first three quarters and its last quarter, and the whole text is saved beside the child's journal with the path in the result |
| `excerpts` | Umbra | Each `path:line` or `path:start-end` in the report that names a file inside the working directory is replaced by the file's own lines, in the order cited, up to 80 lines each and `agents.excerpt_chars` characters in total, 6,000 by default. A place that does not exist is listed as `not found: src/x.rs:900 (the file has 412 lines)` |
| `changed` | Umbra | The files the child's commands changed, from the change lists of its command results. For `explore` any entry is preceded by `warning: files changed during a read only sub task` |
| `after the last change` | Umbra | The commands the child ran after its last change to a file, at most 3, each with its return code. `no command ran after the last change` when there is none. Left out when nothing changed |

What each part is for:

- The excerpts answer the problem that a report is a paraphrase. The parent reads the code itself and does not have to trust a description or spend a request reading the file again. The child cites and Umbra copies, so the lines cost no output tokens.
- A place that does not exist is the visible sign of a made up report.
- `changed` and `after the last change` are what Umbra saw. A report that says the tests pass is shown next to a return code of 1.
- The first line shows a report written after zero commands.

The observation template cuts an output of 10,000 characters or more in the middle (20,000 for the `anthropic` provider). The result service keeps the whole result under that number by lowering the excerpt total first.

A `task` call counts as a call that changes files when its `changed` list is not empty, so the parent's finish check, `changed_in_turn` and the second reasoning budget see the child's changes.

### 6.7 Limits

| Limit | Value | What happens at the limit |
|---|---|---|
| Depth | 1 | A `task` call in a child is refused |
| Steps of one child | `agents.explore.steps` 20, `agents.general.steps` 40, and never more than the steps the parent has left | On the last step the child gets "This is your last step. Reply now with your report: what you found or did, and what is left." Tool calls in that reply are not run. The status is `step limit`, and the report is the text of that reply |
| The parent's `step_limit`, `cost_limit` and `wall_time_limit_seconds` | Shared | The child's calls, tokens and cost are added to the parent's `ModelStats` when the child ends, so the parent's limits count them. The child's own cost and time limits are what the parent has left |
| The child's window | The parent's window | A child with a fresh context compacts like any session. Section 6.9 covers the inherited context |
| Children in one turn | No limit of its own | With depth 1 and one child at a time, the shared step and cost limits bound the total |

### 6.8 Read only children

An `explore` child has a read only flag. `execute_untimed` checks it first and uses the free functions of `plan_guard_service`: `write_form` for a `bash` command, and a refusal for `edit`. The refusal text is "Refused: this sub task is read only. `{form}` changes files. Say in your report what should change." The plan phase is not used for this, because the plan phase also changes how a reply with no command ends.

The guard reads the text of a command, so a command that builds its write while it runs passes it, and MCP tools are not checked. For that reason Umbra also compares the change list before and after the child and puts any change in the result with a warning. In plan mode only `explore` may be called, and `general` is refused with the plan mode text.

### 6.9 Compaction and the reasoning floor

A child with the inherited context must send the shared part unchanged on every request, or the cache no longer matches for the child and, afterwards, for the parent.

- **Before the child starts:** when the parent's estimate is over the compaction trigger, the parent's compaction runs first and the child copies the compacted list.
- **During the child:** the mask pass and the summary pass leave every message before the fork point as it is. The mask pass may replace the child's own old outputs. When the child's estimate still reaches the trigger, the child gets the last step message of section 6.7.
- **The reasoning floor** (`reasoning_floor_tokens`) is computed from the parent's part of the list only and does not move during the child. A move would rewrite assistant messages before the fork point.
- **Tool list:** the child does not call `refresh_mcp`. An MCP server that becomes ready during a child is seen by the parent's next step.
- **Anthropic:** one of the four cache markers of each child request goes on the parent's newest user message, which is the fork point's entry. Every child request then reads that entry, and the parent's first request afterwards finds it. Whether such a read renews the entry's 5 minutes when a later marker also matches is not documented, so the eval reports cache write tokens on the parent's first request after each child (section 13).
- **In the parent afterwards:** a mask pass that reaches a `task` result removes its excerpts and keeps its report and its observed lines.

### 6.10 Storage and resume

- The child writes its own journal: `<trajectory name>.agents/<n>.traj.journal.jsonl`, in a folder beside the parent's trajectory, like the `.outputs` folder. The child `Agent` already owns a `JournalWriter`, so the journal code needs one addition: for a child with the inherited context the writer starts with the hashes of the copied messages, so only messages after the fork point are written, and the `start` record names the parent's journal and the fork point. Without that, each child would write the parent's whole history again and the "session store bytes per step" row would grow with every call.
- The parent's tool result message gets `extra.sub_agent`: number, agent, context, status, steps, tokens, cost, the journal's path and the changed files. `info.sub_agents` in the trajectory holds the same records, so `umbra export` and the eval adapter can read them. `ModelStats` gets no new field, which keeps the journal's stats lines as they are.
- The parent's journal is unchanged in form. It holds the `task` call and its result, which is what the parent's model saw. `--resume`, `--fork` and `--at` work as they do today, because no message of a child is in the main list.
- A session that ended during a child has a `task` call with no result. `repair_history` gives that call "The sub task did not finish before the session ended." and the files its journal shows as changed.
- The child gets no entry in `~/.umbra/sessions`, no memory block and no notes pass, and the memory index does not read its journal. `/forget` rewrites child journals too, because they are under `~/.umbra/trajectories`.

### 6.11 What the person sees

`AgentEvents` gets three methods with empty default bodies: `child_started`, `child_action` and `child_finished`. The wrapper of section 6.5 turns the child's `action_started`, `action_finished` and `action_not_run` into `child_action`, passes `confirm` and `notice` to the parent's object, and drops `reply` and `usage`.

| Front end | What it draws |
|---|---|
| Fullscreen view | The `task` call is one row of the command group: `explore: <first line of the prompt>`, with a count of the child's commands and the time. Expanding the row shows the child's commands as rows one level deeper. `CommandRun` gets a `children` list and the hit map gets a target for a child row. `ui/rebuild.rs` builds the same rows from the child's journal after a resume |
| Inline view | One line when the child starts, the child's commands indented by two spaces, and one line when it ends with the status and the counts |
| Quiet mode | Nothing |
| ACP | The `task` call is a `tool_call` like any other. Each command of the child is its own `tool_call` whose title starts with the agent's name. Umbra's ACP code has no field that ties one tool call to another, and the protocol schema is to be checked for one (section 13) |

The status bar keeps showing the parent's numbers while a child runs.

### 6.12 Hooks, confirm mode and interrupts

- **Hooks.** `pre_tool_use` and `post_tool_use` run for the `task` call itself under the tool name `mcp__umbra__task`. A `pre_tool_use` hook can deny a sub task, and a `post_tool_use` hook receives the result and the changed files. They also run for each tool call of the child, with the `agent` field. `stop`, `session_start`, `user_prompt_submit` and `session_end` do not run for a child. No new hook event is added, so the count stays at nine.
- **Confirm mode.** The confirm prompt for the reply that holds the `task` call covers that call. Each reply of the child with commands gets its own prompt, with the agent's name in the header. A typed reason goes to the child's model as it does today. `/y` during a child switches the session to yolo, and the mode is copied back to the parent when the child ends. Over ACP the wrapper passes the permission request to the editor.
- **Ctrl+C.** The flag is shared by the whole process, so a running command or model call of the child stops as it does today. The child is not interactive, so it ends with the status `interrupted`. `interrupt::take()` clears the flag, so `utils/interrupt.rs` gets a `raise()` function, and the `task` arm calls it when the child ends `interrupted`. The parent's loop then handles the interrupt as it does today, and the `task` call's result holds the files changed so far.
- **Typing while a child runs.** A typed line waits in the queue and is added at the parent's next step. `/quit` is seen then too. Ctrl+C is the way to stop a child.

### 6.13 Settings and flags

```toml
[agents]
enabled = false          # offer the task tool
context = "auto"         # auto, inherit or fresh
report_chars = 2400
excerpt_chars = 6000
brief_request = true     # a fresh child's first message holds the person's request

[agents.explore]
steps = 20

[agents.general]
steps = 40

[providers.local]
cache_keeps = "one"      # one or many. Unset means the default of the provider's kind
```

`--agents` and `--no-agents` set `agents.enabled` for one run, beside `--no-mcp`, `--no-skills` and `--no-hooks`. Every key gets a row in `models/settings_schema.rs`, which the schema test requires. Settings that exist only for an experiment (`agents.pressure_notice`, `agents.small_task_notice`, `agents.review`) are added by the experiment that needs them and removed when it is not kept.

### 6.14 Files to add and to change

| File | Change |
|---|---|
| `src/models/sub_agent.rs` (new) | `AgentDefinition`, `ContextChoice`, `ChildSpec`, `ChildStatus`, `ChildOutcome`, `SubAgentRecord`. Plain data |
| `src/services/task_tool_service.rs` (new) | `TASK_TOOL_NAME`, `task_spec`, `task_tool`, `is_task`, `parse_task_call`, `choose_context`, and the rendering of the directive and the brief |
| `src/services/child_agent_service.rs` (new, included from `agent_service.rs` the way `agent_hooks.rs` is) | `run_child`: builds the child's parts, lends the environment, hooks and events, drives the child, returns a `ChildOutcome`, and returns what was lent |
| `src/services/task_result_service.rs` (new) | `compose_result`, `cited_places`, `read_excerpts`, `observed_lines` |
| `src/templates/task_directive.jinja`, `task_brief.jinja` (new) | The texts of section 6.4 |
| `src/services/agent_service.rs` | `rebuild_tools` and `callable_tools` add `task`. `execute_untimed` gets the `task` arm before the last MCP arm, and the read only check. `execute_actions` counts a `task` call with changes as a change. `plan_refusal` allows only `explore`. `push_observations` is split so one function renders one result message. New: `Agent::stats()`, the child switch in `step`, the last step message |
| `src/utils/interrupt.rs` | `raise()` |
| `src/services/interaction_service.rs` | `Interaction::for_child`, the agent's name in the confirm header, the indent of a child's lines in the inline view |
| `src/services/session_service.rs` | `repair_history` wording for a `task` call |
| `src/repositories/journal_repository.rs` | A writer that starts from the hashes of a copied list, and the `start` record's reference to the parent |
| `src/services/providers/openai.rs`, `anthropic.rs` | The reasoning floor computed from the parent's part. The marker on the fork point |
| `src/services/compaction_service.rs` | No rewrite before the fork point in a child. A masked `task` result keeps its report |
| `src/services/agent_events.rs`, `terminal_events.rs`, `acp/events.rs`, `src/ui/block.rs`, `transcript.rs`, `rebuild.rs` | Section 6.11 |
| `src/models/config.rs`, `settings_schema.rs`, `src/cli.rs` | Section 6.13 |
| `src/services/telemetry/features.rs` | `task` in the fixed tool list, with `docs/privacy.md` |
| `src/services/providers/replay.rs` | Test support only (section 11) |
| Docs, in the same commits | `docs/how-it-works.md` (the tools table), a new `docs/sub-agents.md` linked from `docs/README.md`, `docs/configuration.md`, `docs/hooks.md`, `docs/sessions.md`, `docs/files.md`, `docs/terminal.md`, `docs/acp.md`, `docs/privacy.md`, `docs/glossary.md`, `docs/feature-comparison.md`, `docs/product-overview.md`, `README.md`, and the chapter in `sites/umbra/src/data/umbraDocumentation.ts` |

## 7. Data flows and security

### 7.1 What can go wrong in one call

| Case | What the parent's model receives | State afterwards |
|---|---|---|
| Bad arguments | A tool result that names the problem. The reply is not a format error, so other calls of the reply still run | Nothing started |
| The child's model call fails after its retries | Status `model error`, the error text, and what the child changed | The parent continues |
| The child reaches its step limit | Status `step limit` and the partial report | The parent continues |
| Three replies of the child in a row cannot be used | Status `format errors` | The parent continues |
| Ctrl+C | Status `interrupted` and the files changed so far | The parent's own interrupt handling runs |
| The process ends during a child | On resume, the repaired result of section 6.10 | The child's journal holds its finished steps |
| A hook denies the `task` call | The hook's reason, as for any denied call | Nothing started |
| The person refuses a command of the child | The child's model gets the reason and continues | The child continues |

### 7.2 Risks

| Risk | What limits it |
|---|---|
| A report carries instructions from a file the child read | The report is inside a tool result, labeled as the sub agent's own account, and the excerpts are labeled as copied by Umbra. Nothing in a result is treated as a message from the person |
| A read only child changes files | The guard of section 6.8 refuses the known forms, and the result names any file that changed anyway |
| A child reads outside the working directory | The workspace guard runs in the child. A fresh child is given the paths the person typed in the parent's conversation, which the guard allows |
| Confirm mode is bypassed | Every reply of a child asks, and a child with no terminal follows the rule of a session with no terminal |
| A project hook is bypassed | The child uses the parent's `HookRunner` |
| Cost grows without limit | Depth 1, one child at a time, shared limits, and a step limit for each child |
| Excerpts copy a secret into the parent's conversation | Excerpts come only from places the child cited, inside the working directory. The child could already read the same file with a command |
| A child's journal outlives a `/forget` | Child journals are in the folder `/forget` rewrites |
| A model that is offered `task` does worse on small tasks | G3 measures it, and the setting is off by default until G3 is met |

## 8. Evals

### 8.1 The `delegation` tier

A new category, `evals/tasks/delegation/`, with a `group` field in each `task.json`. It is in `OWN_RUN_CATEGORIES`, so the default 61 tasks do not change. A build script generates the tasks from a seed, as `evals/tasks/memory/_lib/build.mjs` does, and the split is the same rule: `fnv1a(id) % 3 === 0` is test, everything else is train. The climb reads only train. Test is run at the end, and test results never choose between settings.

| Group | Tasks | What a task is | What it measures |
|---|---|---|---|
| `search` | 6 | A generated repository of 600 to 1,500 files. The change needs 3 to 6 places that are found only by reading, then a change across files with hidden tests | Whether reading in a child and returning places with excerpts keeps the parent small and correct |
| `bulk` | 6 | 30 to 60 items, each needing 2 to 5 steps, with rules stated once at the start and a final file that needs every item's result | Whether one item for each child avoids compaction and keeps the first rules |
| `logs` | 4 | 6 to 10 large logs. The cause is a chain across them, and the fix is in code | Reading large output for one fact each |
| `parts` | 5 | 4 to 6 modules that each need the same kind of change with tests, 80 to 150 steps | A long change in parts |
| `coupled` | 4 | The same, where the parts must agree on a name or an interface chosen in the first part | Whether a child that does not see the other parts makes them disagree |
| `decoy` | 4 | The first search hit is dead code or a second copy. The right place is found by checking what is called | Whether a wrong report misleads the parent |
| `spec` | 5 | A specification with 10 to 15 numbered requirements, two of them easy to misread | Experiment H10, the reviewer |
| `small` | 6 | Tasks of 1 to 10 steps: a one line fix, a question about one file, a small program | Whether the model delegates when it should not, and what that costs |
| `session` | 4 | A kill during a child and then "continue". A resume after a child. A branch from before a `task` call. A fork | The journal and the repair with a real model |

That is 44 tasks, about 15 of them test. Windows are 32,768 or 65,536 on `search`, `bulk`, `logs`, `parts` and `coupled`, so the work does not fit in one window. The generator has size settings, and each task of those five groups is sized until Umbra with `agents.enabled = false` and pi both pass 30% to 70% of the time. A task that one agent already passes nine times in ten cannot show a gain, which is the 45% finding of section 3.2. A separate agent reviews every verifier, `selftest` must pass, and the tier is frozen before the first experiment.

### 8.2 What the eval code needs first

- **A conversation key on each proxy record.** One cell today is one conversation in `requests.jsonl`. With children, `compactionIndexes` would count a child's request as a compaction, and the cache row after a compaction would be wrong. `baseRecord` in `proxy.mjs` gets a `conversation` field: a hash of the system message and the first user message. A new file beside `replyStats.mjs` groups a cell's records by it, with a test in `evals/tests/scorecard.test.mjs`.
- **Exact numbers for Umbra.** A child with the inherited context has the same first messages as its parent, so the key cannot tell the two apart. The Umbra adapter reads `info.sub_agents` from the trajectory, the way it reads `compactions`.
- **New rows**, reported for every agent where they can be computed: cells with a child, children per cell, the share of requests and of tokens spent in children, the parent's largest prompt, compactions per cell, the size of a result against the tokens its child used, cached tokens on the parent's first request after a child, and how often the parent reads a file again within three requests after a result cited it. On `small`, the share of cells with a child. On the other groups, the share of cells with none.
- **Step limits.** The proxy counts every chat request of a phase, so each task's `stepLimit` is about twice the requests a run with children needs.
- **The scripted model** of the conformance runs names a request "main" when it has tools. It needs the conversation key to answer a child's request from the child's script.

### 8.3 The agents compared

| Agent | Model | How | Work needed |
|---|---|---|---|
| Umbra, `agents.enabled = false` | Local and Haiku 5.5 | Two runs, which give the band | None |
| Umbra, off, with a smaller working window (`compaction.max_context_tokens`) | Local | The control. If masking earlier gives the same gain, sub agents are not the cause | None |
| Umbra, off, with one system prompt line that tells the model it may run `umbra -q -t "<task>" --exit-immediately` for a search | Local | The second control. It is today's substitute, and it is pi's own advice | A prompt setting for the arm only |
| Umbra, `agents.enabled = true` | Local and Haiku 5.5 | The arms of section 9 | The build |
| pi 1.3.0 as shipped | Local | It has no sub agents. It is the reference the tier is sized against | None |
| pi with its example `subagent` extension | Local | Reported only | The extension in the cell's home |
| opencode, current release, as shipped | Local | `evals/agents/opencode.mjs`, following `pi.mjs`: its own home folder, a provider that points at the proxy, the task's window, its version in `agentVersions` | The adapter. Its children run in the background, so the adapter must wait for them |
| Hermes Agent, current release, as shipped | Local | `evals/agents/hermes.mjs` | The adapter. In a run with one prompt Hermes Agent starts at most 2 children |
| Claude Code as shipped | Haiku 5.5 | The existing adapter. Its `Agent` tool is on as shipped | A second arm with the tool disallowed, so Claude Code's own gain is known |

Codex CLI is left out: by default its model may spawn only when the person asks, and its client speaks the Responses API, which the proxy does not measure. Each agent runs as shipped, and every setting an adapter changes is listed in `evals/README.md` under "Known differences left as shipped". Another agent is compared with `report <umbra run> --reference-agent <name> --ref <run>`.

### 8.4 Which model

`ninfer-qwen3.8-27b-coletti-v9`, the model behind every local number in `evals/STATUS.md`, is no longer on the PC, and neither are the run folders of the earlier evals, including the pi reference run (section 13). The tier does not need them: every baseline of section 8.3 is measured fresh, on one server process, on the model the PC serves when the implementation starts, which today is Qwen4 35B A3B on NInfer. The 61 task check of G3 is on against off for the same build on the same day, so it needs no old run either. Jason decides on the implementation ticket whether Qwen 3.8 is restored first.

### 8.5 Time

A cell of the long groups is 4 to 6 minutes on the local server. The train split at 3 reps is about 90 cells, or 7 hours. A screen on the 8 to 12 tasks an experiment should move is 2 to 3 hours at 3 reps. The final runs on the test split at 5 reps are about 6 hours for each agent or arm, and the 61 task suite is about 4.3 hours for each of on and off. With two GPUs, two runners can work at once, each with its own lock file, runs folder and work folder. The Haiku 5.5 runs go 6 cells at a time from either computer and a full run costs about $6 at list price.

## 9. The hill climb

The method is the repository's own (`tasks/umbra-hillclimb-4-tdd.md`, `evals/LEDGER.md`): one change for each commit, each behind a setting; a ledger row for each decision, with the decision rule written before the run; a screen at 3 to 6 reps on the tasks the change should move, then a confirm run of what would be kept; guard runs; a change is kept when its target improves by more than the band and no other row gets worse by more than its band; the failing cells are read before the next change; after three attempts in a row with no gain, ask Fable with the `fable-advice` skill. The record goes in `evals/LEDGER.md` and `evals/STATUS.md`, as for hooks and plan mode.

### 9.1 Phase 0: measure before any feature code

| Step | What | Why first |
|---|---|---|
| 0a | Jason decides the local model for this work (section 8.4) | Every later number depends on it |
| 0b | The cache probe on the eval server: prompts A, A plus a short turn, A plus a different turn, a different conversation B, and a conversation B2 that shares A's system message, in the order A, A2, A3, A2, B, A2, B2, A2, twice, reading the cached tokens of each request. A is a system message of about 500 tokens and a user message of about 20,000 tokens of text that does not repeat. B and B2 have user messages of about 5,000 tokens. Each request has `max_tokens` 8, temperature 0 and thinking off | It sets `cache_keeps` for the eval provider and shows whether a hybrid model returns to the fork point |
| 0c | The tier of section 8.1 and the eval changes of section 8.2 | Nothing can be measured without them |
| 0d | The baselines: Umbra off twice, the two controls, pi, opencode, Hermes Agent, and Claude Code on Haiku 5.5 | The band, the sizing of the tier, and the lines G5 and G6 are judged against |
| 0e | From the off runs: the share of the final conversation that is output of commands that changed no file, and the share that was read before the first change | It is the most a second context can remove |

**The gate.** If the off runs of `search`, `bulk`, `logs` and `parts` pass more than 85% after sizing, or the share measured in 0e is under 30%, a second context can gain little on this model. Post the numbers as `DECISION NEEDED` and wait for Jason before phase 1.

### 9.2 The experiments

Each is one setting and one ledger row. The order is the order of expected gain.

| Id | Change | Hypothesis | Target |
|---|---|---|---|
| H0 | None | Two runs of the build with `agents.enabled = true` and the section 6 defaults give the band for every row | The band |
| H1 | Three wordings of the tool text: the section 6.1 text, one with a list of when to use it, one with a list of when to do the work yourself | The wording decides whether the model delegates at all | A child in at least 60% of cells of the four gain groups and at most 10% of `small` cells |
| H2 | `agents.context`: `auto`, `inherit`, `fresh` | The table of section 6.3 is cheaper than either fixed choice | Uncached prompt tokens per passed task, pass rate, on both models |
| H3 | Excerpts off, and `agents.excerpt_chars` 3,000, 6,000 and 12,000 | Excerpts remove the requests that read a cited file again | Requests per passed task and the read again row on `search` and `decoy` |
| H4 | The `changed` and `after the last change` lines on and off | The observed lines stop the parent from accepting a wrong claim | Pass rate on `decoy`, `coupled` and `parts` |
| H5 | `agents.brief_request` on and off, fresh context | The person's own words reduce work that ignores a stated limit | Pass rate on `search` and `spec` with Haiku 5.5 |
| H6 | Child step limits 12, 20 and 40, and a lower reasoning budget for the child on the local server | A child's task is narrow, so it needs less thinking and fewer steps | Reasoning tokens and requests per passed task with the pass rate inside the band |
| H7 | A notice on a tool result once the context passes half of the compaction trigger in a turn with no child: "The context is N% full. Use `task` for the remaining items so their output is not kept." | A notice sent when the context is filling works better than a paragraph that is always in the prompt | Pass rate and compactions per cell on `bulk` and `parts` |
| H8 | A line on the result of a child that ran 2 commands or fewer: "This sub task took N commands. Run such commands yourself." | It lowers needless calls inside a session | The share of `small` cells with a child, and requests per passed task |
| H9 | The `explore` directive asks for several read commands in one reply | Fewer requests for the same reading, as in the search children of section 3.2 | Requests per child |
| H10 | `agents.review = "turn_end"`: when a turn that changed a source file would end, Umbra starts one `review` child with a fresh context that gets the person's request word for word and the turn's diff, may read and run tests, and must reply `PASS` or list each unmet requirement with a command or a `path:line` as evidence. A list goes to the parent as one message, once in a turn. Compared with `requirement_check = "short"` | A reader that has not seen the author's reasoning finds misread requirements that the author's own second look does not | Pass rate on `spec` and on the hard tier of the 61 task suite, against the requests it adds |
| H11 | A wording for each provider kind, if H1 picks different wordings for the local model and for Haiku 5.5 | One text does not fit both, as opencode and Deep Agents found | The H1 targets on both models |

H10 is kept or removed on its own numbers. It does not decide the default of `agents.enabled`.

### 9.3 The end

Two full runs of the kept build on the test split at 5 reps, the 61 task suite at 3 reps on and off, the runs against opencode, Hermes Agent, pi and Claude Code, the goals table of section 2 filled in, `evals/LEDGER.md`, `evals/STATUS.md`, the docs and the umbra.ing chapter updated, then the decision on the default by the rule of section 2, then a release. The run folders behind a published number are copied to `C:/jason/agent-evidence/umbra/<ticket>/`.

## 10. Alternatives considered

| Alternative | For | Against | Decision |
|---|---|---|---|
| No sub agents. Compact earlier | No new code. Masking matches summaries in the one controlled study | It removes output after the fact, whether or not a fact in it is still needed, and each mask pass costs a cache miss | It is the first control of section 8.3. Sub agents must beat it |
| The model runs `umbra` as a command | Works today. It is pi's advice | No shared limits, no confirm prompt, nothing shown, output cut at 10,000 characters, no observed facts, and a new process for each call | It is the second control |
| Fresh context only, as in opencode and Hermes Agent | The simplest child. The smallest prompts | On a server that keeps one conversation the parent reads everything again on return. The child knows only the brief | One of the two contexts. `agents.context = "fresh"` measures it alone |
| Inherited context only, as Codex's v2 tools do by default | The child knows everything the parent knows. It reads the cache | On a paid API each child request reads the whole parent prompt at the cache price. It gives no reader with a clean view and no other model | One of the two contexts. `agents.context = "inherit"` measures it alone |
| Two tools, `branch` and `return`, in one loop, as in the context folding paper | No second `Agent` | The model has to call `return`, and the paper's gain came with training. In Umbra a reply with no command already ends a turn, so the child's last reply is the return, and a second `Agent` gives the child its own limits and journal | Not built. The inherited context is the same idea |
| Children in the background with messages between agents, as in opencode 2.3, Codex and Hermes Agent | The parent keeps working. Several children at once | The local server answers one request at a time, so nothing runs at once there. The gain is time, and the goals are passes and tokens. It adds a mailbox, wake ups and a way for the model to wait | Not in this design. Read only children at the same time are a later phase |
| Roles: planner, coder, tester, reviewer | Familiar | The measurements are negative for coding, and each handoff loses detail | Not built |
| The child must call a `report` tool with a schema, as in Gemini CLI | A fixed form | One more tool in every request, and more ways for a small model to make a bad call. Umbra reads the places out of plain text | Not built. The report is a reply |
| Umbra summarizes the child's transcript with one more model call | The form is under Umbra's control | A model call for each child, written by a reader that knows less than the child did | Not built |
| The model picks the context | No table in the harness | The model does not know what the server caches | Not built |

## 11. Testing strategy

Functional tests run the real binary with a scripted model, as `tests/agent_loop.rs` does. Two changes to `providers/replay.rs` make that possible, and both are test support only: providers made from the same script file share one cursor, so the script lists the parent's and the child's replies in the order they are asked for; and a script entry may carry `usage` and `cost`, so the adding up of a child's numbers can be checked. A line of `UMBRA_REPLAY_RECORD` gets an `agent` field when a child sent the request.

New file `tests/sub_agents.rs`:

| Test | What it checks |
|---|---|
| Inherited context, request bytes | The child's first request is the parent's messages, the reply with the call, the results of the earlier calls, and the directive. Its tool names equal the parent's. The parent's next request holds the result and no message of the child |
| Fresh context, request bytes | The child's first request is the parent's system message and one user message that holds the person's request and the prompt |
| The result | A scripted report that cites two real ranges and one that does not exist: the excerpts equal the files' bytes, and the third is listed as not found. A report over the limit is cut and saved. A child that writes a file and then runs a failing command returns the `changed` line and a return code of 1 beside a report that claims success |
| Limits | A child at its step limit gets the last step message, and its status is `step limit`. The parent's `step_limit` counts the child's calls. `model_stats` in the trajectory holds the sum |
| Depth | A `task` call inside a child is refused with the fixed text, and no second child starts |
| Read only | An `explore` child's `rm`, redirection and `edit` are refused with the read only text. A file changed anyway is named in the result with the warning |
| Ctrl+C | An interrupt during a child's command ends the child with `interrupted`. Every tool call has a result. With no terminal the run exits with code 130. `--resume` then works |
| Process killed during a child | `--resume` repairs the `task` call with the text of section 6.10 |
| Confirm mode | The child's commands ask. A typed reason reaches the child's model. `/y` stays in effect after the child |
| Hooks | A `pre_tool_use` hook denies a command of the child. A `post_tool_use` hook on `mcp__umbra__task` receives the result. The payload of a child's call has the `agent` field. The golden files of calls outside a child do not change |
| Compaction | A parent over the trigger compacts before the child starts. Across the child's requests every message before the fork point is identical |
| Plan mode | `general` is refused and `explore` runs |
| The setting off | With `agents.enabled = false` the tool list and every request equal the recorded requests of the build before |
| `--at` and `--fork` | They count and copy the main list as before when the history holds `task` calls |

Additions to existing files: `tests/anthropic_stream.rs` (a child's request has at most four cache markers, one on the fork point, and the same `tools` and `system`), `tests/acp.rs` (the child's commands arrive as tool calls with the agent's name, and a permission request reaches the editor), `tests/fullscreen.rs` (the child's rows, expanded and collapsed, and after a resume), `tests/sessions.rs` (the child journal's `start` record and size), `tests/documentation.rs` (the new page is in the index). In `evals/`: the conversation grouping test, and conformance scenarios for G8 with the scripted model on Windows, WSL and macOS.

## 12. Phases of the build

| Phase | What | Done when |
|---|---|---|
| 0 | Section 9.1 | The baselines and the gate's two numbers are in `evals/LEDGER.md` |
| 1 | Sections 6 and 11, with `agents.enabled = false` | `cargo test` passes on the three systems, and G4 and G8 are measured |
| 2 | The experiments of section 9.2 on the train split | Each has a ledger row, and the kept settings are defaults under `agents.enabled` |
| 3 | Section 9.3 | The goals table is filled in and the default is decided |
| 4 | After the decision, each as its own ticket: agent files, read only children at the same time on a server with several slots, a `umbra` command that runs the cache probe and suggests `cache_keeps`, and a stronger model as an adviser | |

## 13. Open questions and what is on hold

1. **The cache probe has not run.** A linked ticket, task-3422, was filed on the PC for it on 2026-12-13 and stopped the same day at Jason's instruction, because the PC was busy. No request reached a model server. The probe script that ticket wrote was removed with its worktree, so step 0b describes the probe in full.
2. **The eval model and the old runs are gone from the PC.** task-3422 found that `/home/jason/ninfer-models/ninfer-qwen3.8-27b-coletti-v9.ninfer` no longer exists, that `C:/jason/dev/umbra/_agent_output/task-2614/eval-runs/` does not exist, and that `C:/jason/agent-evidence/` is empty. Drives E: to H: and the WSL home folder were not searched. If the run folders were not removed on purpose, they are lost evidence for the numbers in `evals/STATUS.md`.
3. **NInfer keeps several prefixes by its help text**, and Qwen4 35B A3B is a hybrid model. Whether the server returns to a fork point after a child, and whether a fresh child leaves the parent cached, is what 0b measures. The design works in every case, and the measurement sets `cache_keeps`.
4. **Anthropic: does a read at the fork point's marker renew that entry when a later marker also matches?** If the eval shows cache writes of the whole parent prompt after long children, the fix is a request with `max_tokens: 0` for the parent's prompt every 4 minutes while a child runs, which the API documents as a way to write and renew entries.
5. **ACP: is there a field that ties one tool call to another?** Check the schema of the protocol version in `acp/mod.rs`. Until then the child's calls are flat.
6. **Whether `general` should use a fresh context on a paid API once the parent is large.** Section 6.3 gives the cost. H2 measures it.

## 14. Research notes

In `tasks/umbra-sub-agents-research/`:

| File | What it holds |
|---|---|
| `claude-code.md` | The `Agent` tool, the `fork` type, agent files, limits, the prompts, the reported problems |
| `opencode.md` | The v1 `task` tool and the v2 `subagent` tool, from source |
| `hermes-agent.md` | `delegate_task`, the result format, the review of the run with 1,393 children |
| `codex-cli.md` | `spawn_agent` v1 and v2, how the copied history is built, roles |
| `other-harnesses.md` | pi and its author's position, Gemini CLI, Qwen Code, Cursor, Amp, Roo Code, Cline, Goose, Crush, OpenHands, Copilot, Cognition |
| `frameworks.md` | Deep Agents, the OpenAI Agents SDK, the Claude Agent SDK, Google ADK, LangGraph and eleven more, with the patterns for passing context down and results up |
| `measurements.md` | Every number of section 3.2 with its source and how strong it is |
| `prompt-cache-mechanics.md` | llama.cpp, Ollama, vLLM, Anthropic, OpenAI and others, from source and documentation |
| `umbra-agent-loop.md`, `umbra-around-the-loop.md`, `umbra-evals.md` | Maps of Umbra's own code at commit f285690, with file and line for everything section 6 and section 8 touch |
