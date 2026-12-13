# opencode sub agents: source verified account

## 0. Scope and versions read

- Repository read: `github.com/sst/opencode` (redirects to `anomalyco/opencode`), default branch `dev`, shallow clone, commit `2894a2411218fd55e435ba0f1d1a15c07d46f019` (2026-12-13). Short form used below: `@2894a24`. [SOURCE git log @2894a24]
- The repository no longer has `packages/opencode/src/tool/task.ts`. `dev` is OpenCode V2 (CHANGELOG top entry `v2.5.1`, 2026-12-09). The code moved to `packages/core/src`, `packages/schema/src`, `packages/tui/src`. The V1 `task` tool was replaced by a `subagent` tool. [SOURCE CHANGELOG.md:1-6 @2894a24]
- V1 source (the `task` tool you named) was read separately from tag `v1.19.6` (`f4e363c8295fa90a03dddc451882fffe8fbce357`) via raw.githubusercontent.com. Where this report says "V1" it means that tag. [SOURCE packages/opencode/src/tool/task.ts @v1.19.6] Tag `v1.1.30` (`09d2fd57`) was also read for the oldest result format.
- Subagents became always background in V2.3.0 (2026-11-13). [SOURCE CHANGELOG.md:886-899 @2894a24]
- Docs read: `services/site/src/docs/content/{agents,permissions,tools,config,commands}.mdx` in the clone, and `opencode.ai/docs/agents` fetched live. The live agents page matches the repo page. [DOCS https://opencode.ai/docs/agents]
- Paths below are relative to `packages/core/src` unless stated.

## 1. Invocation

### V2 `subagent` tool (current)

Tool name `subagent`. Input schema [SOURCE tool/plugin/subagent.ts:34-48 @2894a24]:

| Parameter | Required | Description text the model sees |
|---|---|---|
| `agent` | yes | "The type of specialized agent to use for this task. If the user asks for a subagent by a name that is not one of the available subagents, they most likely mean a model: pick a suitable agent and pass the name through the model parameter instead." |
| `description` | yes | "A short 3-5 word label for the task, displayed to the user" |
| `prompt` | yes | "The task for the subagent to perform" |
| `model` | no | 'NEVER set this unless the user explicitly asks for a particular model or variant. It must be a chat model; image and decision models can't run subagents. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant. Do not guess the ID: look the model up with the models tool, filtering to your own provider first.' |
| `sessionID` | no | "Send a follow-up to an existing subagent, running or finished. Omit to start a new one." |

A hook turns empty strings for `model` and `sessionID` into absent keys (models that fill every optional field with `""`). [SOURCE tool/plugin/subagent.ts:220-229 @2894a24]

Tool description, verbatim (701 characters, about 175 tokens). The flag `wait` is false unless the `full_codemode` and `codemode_wait` flags are both on, so the second variant is what a default user sees [SOURCE tool/plugin/subagent.ts:55-64, tool/wait-guidance.ts:3-6 @2894a24]:

```
Spawns an agent in a child session to work on the specified task.
Subagents always run in the background: the call returns immediately with a sessionID, and you receive a `<background-result kind="subagent">` message each time the child goes idle, including after later work.
Keep working on non-overlapping tasks, or briefly tell the user what you launched and end your response. Do not sleep, poll, or proactively check on the child's progress.
New child sessions start with fresh context, so include all relevant context and instructions when you don't pass a sessionID.
Pass the returned sessionID to continue that specific child conversation. A follow-up to a running child joins its current run.
```

How the agent list is added. A session hook (`context`, `compaction`, `generate`) appends to the description, per request, after a blank line: `Available subagents:` then one line per agent `- <id>: <description>`. The list includes agents whose `mode` is not `primary`, that are not `hidden`, and whose `subagent` permission for that id is not `deny` under the calling agent's rules. It is sorted by id. An agent without a description gets "This subagent should only be called when explicitly requested." If the list is empty, nothing is appended. [SOURCE tool/plugin/subagent.ts:231-258 @2894a24] With the two built in agents the appended text is the two lines for `explore` (279 characters of description) and `general` (149 characters).

Because the description is rebuilt per agent and per permission set, a child agent that is denied `subagent` for everything sees no list. The tool itself is still in its tool set unless removed (see section 4).

### V1 `task` tool (v1.19.6)

Parameters: `description`, `prompt`, `subagent_type`, optional `task_id`, optional `command` ("The command that triggered this task"), and optional `background` boolean only when `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS` is on. [SOURCE packages/opencode/src/tool/task.ts:43-62 @v1.19.6] Description is `task.txt` (2,305 characters, about 576 tokens), quoted in section 9. The agent list is prepended by the tool registry as `Available agent types and the tools they have access to:` then `- name: description` lines for non primary agents whose `task` permission is not deny. [SOURCE packages/opencode/src/tool/registry.ts:265-278 @v1.19.6]

### Direct user invocation

- Natural language: "Use the reviewer subagent to review my current changes." [DOCS agents.mdx]
- `@name` mention: the V2 docs do not describe it. The V1 era issue #29616 reports that `@name` for a custom `mode: subagent` agent sent the message to the primary agent, and that the task tool listed only `explore` and `general`. Closed "not planned" on 2026-10-11 because development moved to 2.0. [CLAIM https://github.com/anomalyco/opencode/issues/29616] I did not trace the V2 TUI mention code. Not found in docs; not verified in code.
- Commands: a command file with `subagent: true` (legacy alias `subtask: true`) runs as a child. The command code creates a child session with `parentID`, the title is the command description, model is command model, else selected agent model, else parent model. The child prompt is `"You are a subagent spawned by another session.\n" + <rendered template>`. It starts a subagent job so the result returns to the parent like a tool launched child. If `subagent` is omitted, a child is used only when the selected agent has `mode: subagent`. [SOURCE config/plugin/command.ts:54-100 @2894a24] [DOCS commands.mdx:215-245]

## 2. Agent definitions

### Built in agents [SOURCE plugin/agent.ts:62-125 @2894a24]

| id | mode | hidden | system prompt | permissions added to the default |
|---|---|---|---|---|
| `build` | primary | no | none (baseline prompt) | allow `question` |
| `plan` | primary | no | defined in `plugin/plan.ts` (not read in full) | per docs: allow questions, deny edits except plan files |
| `general` | subagent | no | none (baseline prompt) | deny `question` only |
| `explore` | subagent | no | `PROMPT_EXPLORE` | deny `*`, allow shell, grep, glob, webfetch, websearch, read (ask on `*.env`, `*.env.*`), deny `subagent`, allow `external_directory` |
| `compaction` | primary | yes | none here | base policy |
| `title` | primary | yes | `PROMPT_TITLE` | deny `*` |
| `summary` | primary | yes | `PROMPT_SUMMARY` | deny `*` |

The default rule set for every agent is allow `*`, ask for `*.env` and `*.env.*` reads, allow `*.env.example`. [SOURCE schema/src/agent.ts:53-60 @2894a24] V2 has no built in `scout` agent. [DOCS agents.mdx]

Docs mismatch: `permissions.mdx` says `general` "Denies questions and launching subagents". The code only denies `question`, and a test is named "lets general start subagents but not explore". `config.mdx` agrees with the code ("The built-in `general` subagent can start subagents up to this limit, but `explore` can't"). `tools.mdx` says "default nesting depth is one" but the code default is 2. [SOURCE plugin/agent.ts:70-76, session/subagent-depth.ts:13, test/agent.test.ts:206-219 @2894a24] [DOCS permissions.mdx:235, config.mdx:654, tools.mdx:224]

### `mode`

`primary`, `subagent`, `all`. The tool refuses `primary` agents ("Agent X cannot run as a subagent"). A new custom agent defaults to `primary`. [SOURCE tool/plugin/subagent.ts:108-109, schema/src/agent.ts:52-58 @2894a24]

### Config fields (V2) [SOURCE schema/src/config/agent.ts:11-26 @2894a24]

`model` (`provider/model#variant` or object), `request` (headers and body overlay; docs say the V2 runner stores these but does not yet send them), `system` (replaces the baseline system prompt), `description`, `mode`, `hidden`, `color` (`#rrggbb`), `steps` (positive int), `disabled`, `permissions` (ordered rules of `{action, resource, effect}` with effect `allow|ask|deny`, last match wins). The runtime `Agent.Info` also has `instructions` (text added while the agent is selected, without replacing the baseline prompt). [SOURCE schema/src/agent.ts:23-44 @2894a24] [DOCS agents.mdx "Permissions"]

V1 fields still read from legacy files and migrated: `temperature`, `top_p`, `prompt`, `tools` (boolean map, deprecated, converted to permission rules), `disable`, `options`, `maxSteps` (alias of `steps`), `permission`. In V2 `temperature`/`top_p` are no longer agent fields. [SOURCE v1/config/agent.ts:12-61 @2894a24] [DOCS agents.mdx last line]

### Markdown agents

Files at `~/.config/opencode/agents/<name>.md` and `.opencode/agents/<name>.md` (searched upward from the working directory). The loader also scans `agent/`, `agents/`, `mode/`, `modes/`; the `mode*` directories force `primary`. The body becomes `system`. A nested path becomes the id (`team/reviewer`). A `name` frontmatter key overrides the id. Files with keys V2 does not know and none of the V2 only keys (`permissions`, `request`, `system`, `disabled`) are read as V1 and migrated, with the body as `prompt`. Invalid frontmatter skips the file with a warning. [SOURCE config/plugin/agent.ts:22-35,134-195 @2894a24] [DOCS agents.mdx "Locations"]

## 3. Child context

Creation: `sessions.create({parentID, title: input.description, agent, model})`. Persistent session row with `parentID`. [SOURCE tool/plugin/subagent.ts:156-176 @2894a24]

First user message in the child, verbatim from code: `"You are a subagent spawned by another session.\n" + input.prompt`. A follow-up (`sessionID` given) sends `input.prompt` unchanged. [SOURCE tool/plugin/subagent.ts:185-193 @2894a24]

Nothing from the parent conversation is copied. The only inputs are the prompt text, the agent id, the model, and the title. The tool description tells the parent "New child sessions start with fresh context". [SOURCE tool/plugin/subagent.ts:62 @2894a24] Not found: any code path that passes parent messages, files, or a summary into a new child (searched `subagent.ts`, `session/session.ts` `create`, `command.ts`).

System prompt composition (`SessionModelRequest.baseTranscript`) [SOURCE session/model-request.ts:112-135 @2894a24]:
1. Part one: `agent.system` if set, otherwise the baseline from `session/runner/prompt/system.txt` (1,093 characters, with `${OPENCODE_TOOL_GUIDANCE}` filled in for shell/write/edit tools) [SOURCE session/system-prompt.ts:15-38, session/runner/prompt/system.txt @2894a24]. For some models, `plugin/optimize.ts` rewrites part one to a provider tuned override (`anthropic.txt`, `gpt.txt`, `kimi.txt`, ...) but only when the agent has no `system`. [SOURCE plugin/optimize.ts:117-127 @2894a24]
2. Part two: `Instructions.join(initial)`: the session's rendered instruction sources (AGENTS.md style project instructions, skills, references, environment, selected agent `instructions`). The docs say "Project instructions, skills, references, and other instruction sources are still added" when `system` replaces the base prompt. [DOCS agents.mdx "System"] I did not read every instruction source builder; discovery is in `session/instructions.ts` and `instructions/builtins.ts` (not fully read). A file over 512 KiB is skipped. [SOURCE session/instructions.ts:21-23 @2894a24]

So an `explore` child gets only the 670 character explore prompt plus project instructions. A `general` child gets the 1,093 character baseline (or the provider override) plus project instructions.

V1 differs: a V1 child ran the same prompt loop with `agent: next.name`, the agent's `prompt` if any, and the provider prompt. [SOURCE packages/opencode/src/tool/task.ts:200-212 @v1.19.6]

## 4. Tools and permissions in the child

V2 code removes no tools from the child on its own. There is no V2 equivalent of V1's `todowrite`/`task` default denies; I searched `subagent.ts`, `session.ts`, and `agent.ts` for such a rule and found none. What limits a child:
- The child agent's own permission rules. "A custom subagent uses its own permissions, not a subset of its parent's permissions." [DOCS permissions.mdx:272]
- `explore` denies `*` and re-allows a read only set, including denying `subagent`. [SOURCE plugin/agent.ts:84-97 @2894a24]
- `general` denies `question`, so a child cannot stop and ask the user. [SOURCE plugin/agent.ts:75 @2894a24]
- `todowrite` is behind `experimental.todo` (default false). [DOCS config.mdx]

`subagent` permission: the parent's rule for action `subagent` and resource equal to the agent id is checked with `permission.assert` on every call, and the same rules filter the list in the description. Globs work because resources use wildcards. Example from the docs: deny `*`, allow `reviewer`. Choosing "allow always" saves the agent id as a project scoped allow. [SOURCE tool/plugin/subagent.ts:110-117 @2894a24] [DOCS agents.mdx "Modes", permissions.mdx "Approvals"] V1 used `permission.task` with the same glob semantics (`Permission.evaluate("task", item.name, ...)`). [SOURCE registry.ts:265-270 @v1.19.6]

Nesting: `experimental.subagent_depth`, default 2. The tool walks `parentID` up to `limit` times; if the chain is still going, it fails with `Subagent depth limit reached (N). Increase "experimental.subagent_depth" to allow nested subagents.` Depth 2 means a child may start grandchildren, which may not start more. [SOURCE session/subagent-depth.ts:8-21, tool/plugin/subagent.ts:97-105 @2894a24] [DOCS config.mdx:654] V1 default was 1 and V1 denied `task` and `todowrite` in every child unless the child agent's own rules mentioned them. [SOURCE packages/opencode/src/agent/subagent-permissions.ts @v1.19.6]

Permission prompts from a child: the request belongs to the child session. The TUI parent view collects pending permissions from the session and all its descendants into one list (`permissions = [route.sessionID, ...descendantSessionIDs()]`) and shows the first. Rejecting inside a child goes through an extra stage. Changelog: "Permission prompts from a subagent, and from that subagent's own subagents, now appear while you view the subagent's session" and "Fixed a subagent's pending permission request not reappearing after a reload or reconnect." [SOURCE tui/src/routes/session/index.tsx:228-241, routes/session/permission.tsx:247-253 @2894a24] [SOURCE CHANGELOG.md:711,816 @2894a24] Non interactive work (automations) uses `Permission.Unattended`: requests that would ask are denied unless a rule allows them. [SOURCE permission.ts:57-62 @2894a24]

## 5. Model selection

Order in V2: explicit `model` parameter (only if the user asked), then `agent.model`, then the parent session's model. If the parent runs OpenAI with variant `persistent`, the variant is dropped for the child. The model must be a chat model. [SOURCE tool/plugin/subagent.ts:134-155 @2894a24] Continuing an existing child with a different agent switches the child's agent and model. [SOURCE tool/plugin/subagent.ts:137-148 @2894a24]

V1: `next.model ?? {modelID, providerID of the parent assistant message}`, and the parent's variant is reused only when the agent has no model. [SOURCE packages/opencode/src/tool/task.ts:179-184,209 @v1.19.6]

Small model: hidden `title` and `summary` agents exist and are primary. Their model selection was not traced. Not found: any use of a small model to run or summarize a child.

## 6. Execution

- Blocking: no. The V2 tool returns at once with `status: "running"` and the child's `sessionID`. [SOURCE tool/plugin/subagent.ts:183-208 @2894a24] Returned tool text, verbatim (about 530 characters):

```
The subagent is working in the background (sessionID: <id>). You will receive a <background-result kind="subagent"> message when it goes idle, and again after each later round of work.
DO NOT sleep, poll, proactively check on its progress, or duplicate this subagent's work.
Work on non-overlapping tasks, or briefly tell the user what you launched and end your response.
To send it follow-ups or change its instructions while it runs, call subagent again with this sessionID.
```
  (When `wait` is offered, the third line reads "Keep working on other tasks, or call `wait` when you have nothing else to do.") [SOURCE tool/plugin/subagent.ts:21-32 @2894a24]
- The child run is a background job (`SubagentJob.start`) that resumes the child session's execution. [SOURCE session/subagent-job.ts:17-45 @2894a24]
- Parallel children: the baseline system prompt tells the model "Run independent tool calls in parallel. They run at the same time", so several `subagent` calls in one message start several children. Concurrency limit: not found (searched `step.ts`, `subagent*.ts`, `job.ts` for a semaphore or limit). The `batch` tool of V1 is not part of the V2 tool set that I found. [SOURCE session/runner/prompt/system.txt:7-8 @2894a24]
- Step limit: `steps` on the agent. When the step number reaches it, the request gets an extra assistant message: `This is your last step: tools won't run. Reply with what you did, what's left, and what to do next.` and any tool call that step returns the error "Tools are disabled on the last step." No default limit is set on built in agents. [SOURCE session/runner/llm.ts:48-49,309,326-340, session/runner/step.ts:131-132 @2894a24]
- Cancel: stopping a session runs `stopTree`, which marks children as stopping, cancels the session's jobs quietly, interrupts the session, waits, then recurses over children (listing up to 1,000 per level) in a loop until no inbox items, no active run, and no new child remain. A late settlement from a child that is stopping sends no report to the parent. The model can also stop a subagent with the `cancel` tool. A server shutdown interrupts the job but leaves the child resumable; only an explicit cancel releases the child's claim. [SOURCE session/stop-tree.ts:20-56, session/subagent-job.ts:36-41, tool/plugin/cancel.ts:48-76 @2894a24]
- Errors: a failed child reports its error message as the body with state `error`; an interrupted child reports "Subagent cancelled". [SOURCE session/execution/subagent-report.ts:57-64 @2894a24]
- V1 for comparison: the foreground call blocked on `background.wait`, aborting the parent aborted the child (`ctx.abort` listener calls `ops.cancel`), and a child that ended with an assistant error or a last tool part in error state failed the tool call with `Subagent failed (task_id: <id>): <message>`. [SOURCE packages/opencode/src/tool/task.ts:213-223,321-360 @v1.19.6]

## 7. Result return

V2 result is a synthetic user role message in the parent inbox (`delivery: "steer"`), then the parent is woken. Wrapper from `BackgroundResult.render` and `SubagentCompletion.deliver` [SOURCE session/background-result.ts:3-5, session/subagent-completion.ts:84-93 @2894a24]:

```
<background-result kind="subagent" sessionID="<child id>" state="<completed|error|cancelled|running>" description="<3-5 word label>">
<body>
</background-result>
```

Body: all text parts of the child's last completed, error free assistant message after the start of this period, non empty parts joined by a blank line. If none, the literal "Subagent completed without a text response." It is only that last assistant message, not text from earlier steps. No truncation in this path (the `truncate` helper exists in the same file; I did not find it applied to the body). [SOURCE session/subagent-completion.ts:10-34, session/store.ts:225-248, session/execution/subagent-report.ts:57-74 @2894a24]

If the child still has its own background work when it goes idle, `\n\nBackground work still running:\n- subagent (<agent>, sessionID: <id>): <desc>` lines are appended and `state="running"`. [SOURCE session/subagent-completion.ts:45-64,82 @2894a24] Changelog: added so the parent waits for the final report. [SOURCE CHANGELOG.md:910 @2894a24]

Resume: pass `sessionID`. Checks: the session must exist and its `parentID` must equal the caller's session ("Session X is not a child of the current session"). A follow-up to a running child joins its current run; a finished child gets a new period and reports again. [SOURCE tool/plugin/subagent.ts:119-133,178-193 @2894a24]

Metadata the UI gets from the tool call: `{sessionID, status}`. The completion message carries `metadata {source: "subagent", childID, agent, state}`. [SOURCE tool/plugin/subagent.ts:210-214, session/subagent-completion.ts:92 @2894a24] The TUI renders it as `↳ <Agent> finished · <description>` (or `! ... failed`), hover highlights, click navigates. [SOURCE tui/src/routes/session/index.tsx:2447-2495 @2894a24]

V1 result formats: v1.19.6 foreground returns `<task id="<child id>" state="completed">\n<task_result>\n<text>\n</task_result>\n</task>`, where text is the last text part of the child's final assistant message (`findLast`), and errors use `<task_error>`. Background start returns state `running` with "The task is working in the background..." text. [SOURCE packages/opencode/src/tool/task.ts:64-79,224 @v1.19.6] Tag v1.1.30 returned `<text>\n\n<task_metadata>\nsession_id: <id>\n</task_metadata>` and metadata `summary`, a list of the child's tool parts with status and title, which the UI used to show a tool call summary. [SOURCE packages/opencode/src/tool/task.ts:163-185 @v1.1.30]

## 8. Token efficiency

- Child gets no parent history. Cost is the child prompt plus its own system prompt: 670 characters for `explore`, 1,093 for `general`, plus project instructions. [SOURCE plugin/agent.ts:8-18, runner/prompt/system.txt @2894a24]
- Explore prompt tells the child to read ranges, parallelize, and not write. It has no thoroughness levels in V2. V1 `explore` description had "quick", "medium", "very thorough" levels in the agent description text. [SOURCE packages/opencode/src/agent/agent.ts:213 @v1.19.6]
- Prompt caching: each child is its own session with its own `affinity` value, sent as the prompt cache key and as headers `x-opencode-session-id` and `x-opencode-parent-session-id`. A source comment says: "TODO: Persist cache lineage so nested forks reuse the root session's cache key." So a child does not share a cache prefix with its parent. Cache TTL comes from the model's `cache.ttl`. [SOURCE session/model-request.ts:520-536 @2894a24] Media trimming is written to keep the cached prefix stable between cuts. [SOURCE session/model-request.ts:408-420 @2894a24]
- Description cost: the agent list is rebuilt per request, only for permitted agents.
- Compaction: runs per session using the same compaction code, so a child compacts independently; the parent's checkpoint lists its subagents (`SessionCompactionSubagents`) under a flag. [SOURCE session/compaction.ts:216,970 @2894a24] Pruning of old tool output inside a child: not traced.
- Output truncation: changelog says tool output truncation "keeps the beginning of the output". [CHANGELOG.md:~908 @2894a24] Rules not read.
- Accounting: V2 changelog "Included subagent sessions in displayed session costs" (V2.0.x) and an ACP fix for "subagent cost totals". Per child usage lives on the child session; `session/stats.ts` and `usage.ts` not read. [SOURCE CHANGELOG.md:375,2392 @2894a24]
- Provider guidance on restraint is the main token control: see section 9.

## 9. Accuracy: guidance given to the model

V2 gives the parent only the 701 character tool description above plus the per agent descriptions. The model specific overrides add delegation rules:
- `gpt.txt` (verbatim): "# Delegation\n\nDo not spawn subagents unless the user or applicable AGENTS.md/skill instructions explicitly ask for subagents, delegation, or parallel agent work." [SOURCE plugin/system-prompt/gpt.txt:30-32 @2894a24]
- `kimi.txt` (verbatim, 3 sentences): "Handle known lookups and brief checks yourself unless asked to use a subagent. Once you start a subagent, wait for its result instead of repeating the same work yourself. When unsure whether to delegate, do the work directly." [SOURCE plugin/system-prompt/kimi.txt:1 @2894a24]
- `plan` mode text: "Do not modify any other files or ask a subagent to do so." [SOURCE plugin/plan.ts:16 @2894a24]
- `anthropic.txt`, `meta.txt`, others: not searched for delegation text beyond a grep for "subagent", which found only the files above.

V1 `task.txt`, verbatim (2,305 characters, about 576 tokens) [SOURCE packages/opencode/src/tool/task.txt @v1.19.6]:

```
Launch a new agent to handle complex, multistep tasks autonomously.

When using the Task tool, you must specify a subagent_type parameter to select which agent type to use.

When NOT to use the Task tool:
- If you want to read a specific file path, use the Read or Glob tool instead of the Task tool, to find the match more quickly
- If you are searching for a specific class definition like "class Foo", use the Grep tool instead, to find the match more quickly
- If you are searching for code within a specific file or set of 2-3 files, use the Read tool instead of the Task tool, to find the match more quickly
- If no available agent is a good fit for the task, use other tools directly


Usage notes:
1. Launch multiple agents concurrently whenever possible, to maximize performance; to do that, use a single message with multiple tool uses
2. Once you have delegated work to an agent, do not duplicate that work yourself. Continue with non-overlapping tasks, or wait for the result. For background tasks, you will be notified automatically when the result is ready.
3. When the agent is done, it will return a single message back to you. The result returned by the agent is not visible to the user. To show the user the result, you should send a text message back to the user with a concise summary of the result. The output includes a task_id you can reuse later to continue the same subagent session.
4. Each agent invocation starts with a fresh context unless you provide task_id to resume the same subagent session (which continues with its previous messages and tool outputs). When starting fresh, your prompt should contain a highly detailed task description for the agent to perform autonomously and you should specify exactly what information the agent should return back to you in its final and only message to you.
5. The agent's outputs should generally be trusted
6. Clearly tell the agent whether you expect it to write code or just to do research (search, file reads, web fetches, etc.), since it is not aware of the user's intent. Tell it how to verify its work if possible (e.g., relevant test commands).
7. If the agent description mentions that it should be used proactively, then you should try your best to use it without the user having to ask for it first. Use your judgement.
```

The V2 description dropped the "when NOT to use" list, the "trust the outputs" line, the "tell it whether to write code" line, and the verification line. Only "include all relevant context and instructions" remains. [INFERENCE from comparing the two texts]

Explore prompt, V2 verbatim (670 characters, about 168 tokens) [SOURCE plugin/agent.ts:8-18 @2894a24]:

```
You are a file search specialist. You excel at thoroughly navigating and exploring codebases.

Guidelines:
- Your role is EXCLUSIVELY to search and analyze
- Parallelize independent tool calls for searches and reads whenever possible
- Read the relevant parts of files (search matches and targeted line ranges) rather than whole files
- Return file paths as absolute paths in your final response
- You MUST NOT create, modify, delete, move, or copy files, including temporary files and reports
- Shell commands MUST be read-only. NEVER run commands that write files or change system state

Complete the user's search request efficiently and report your findings clearly.
```

Explore agent description shown to the parent, V2 (279 characters): "Read-only search agent for broad searches, when an answer means looking across many files, directories, or naming conventions and you only need the conclusion, not the file contents. It works from excerpts rather than whole files, so it finds code but doesn't review or audit it." The phrase "you only need the conclusion, not the file contents" is the delegation criterion. [SOURCE plugin/agent.ts:79-81 @2894a24]

Explore prompt, V1 (871 characters) [SOURCE packages/opencode/src/agent/prompt/explore.txt @v1.19.6]: lists "Your strengths" (glob, regex search, reading), guidelines naming Glob, Grep, Read, Bash tools, "Adapt your search approach based on the thoroughness level specified by the caller", absolute paths, no emojis, and "Do not create any files, or run bash commands that modify the user's system state in any way".

General agent prompt: none. `general` has no `system`, so it runs on the baseline prompt (1,093 characters, quoted in full in the source file `session/runner/prompt/system.txt`) or the model override. Its description is 149 characters: "General-purpose agent for researching complex questions and executing multi-step tasks. Use this agent to execute multiple units of work in parallel." [SOURCE plugin/agent.ts:70-76 @2894a24]

Output checking: nothing verifies a child's output. The V2 code returns the last assistant text as is. V1 only converted an assistant error or a final tool error into a failed tool call. V1 text says "The agent's outputs should generally be trusted". [SOURCE packages/opencode/src/tool/task.ts:213-224 @v1.19.6] Not found: any verifier, grader, or second pass over a child's result in `core/src`.

## 10. UI

- Composer has a `subagents` tab listing the session family as a tree (`sessionFamily` with prefixes), with agent name, title, status, running job count, and a filter (default: active only; `ctrl+a` toggles). [SOURCE tui/src/routes/session/composer/subagents-tab.tsx:1-70 @2894a24]
- Keybinds: `session.child.first` (down, "Toggle subagent picker"), `session.child.next` (right), `session.child.previous` (left), `session.parent` (up). [SOURCE tui/src/config/keybind.ts:140-143 @2894a24]
- A child session opens as its own session route; a child view shows its parent's side panel tabs. Completion appears in the parent as a timeline row `↳ Explore finished · <description>`. Changelog: subagents shown as separate timeline rows by default, model, status and elapsed time shown in the composer area, activity capsule to manage running subagents and shells. [SOURCE CHANGELOG.md:494,1748,1770,1775 @2894a24]
- Pending permission requests from descendants show in the parent view (section 4).

## 11. Known problems and history

From the V2 changelog [SOURCE CHANGELOG.md @2894a24]:
- 2026-11-13, v2.3.0: subagents became always background; the foreground blocking mode is gone. Same release: report says "still running" when the child has pending background work, so the parent does not treat a partial answer as final (line 910).
- Fixed a finished subagent being reported as still running when its answer quoted the "Background work still running" heading (line 795). The marker is plain text inside the body, so quoted text can confuse the parser.
- Parent wake recovery after subagent reports (line 315). Permission prompt not reappearing after reload (line 711). Child permission prompts shown from the parent view (line 816).
- Moving a session moves its subagents (451). Subagent processes for the Claude Agent provider stop when the child goes idle (366).

From GitHub (third party, via fetched pages):
- #29616 custom `mode: subagent` agents not offered in the task tool or reachable by `@name`; local model users saw the same; closed not planned, moved to 2.0. [CLAIM https://github.com/anomalyco/opencode/issues/29616]
- #5894 plugin hooks (`tool.execute.before`) did not see subagent tool calls in V1; maintainer could not reproduce; a commenter said calls through the `batch` tool skipped plugin hooks; closed by a stale bot. [CLAIM https://github.com/anomalyco/opencode/issues/5894]
- #4439 a stuck subagent with no way to open nested children (v1.0.72). Details not read. [CLAIM https://github.com/anomalyco/opencode/issues/4439]
- Over delegation: the repository's own answer is model specific prompt text that says not to delegate (`gpt.txt`, `kimi.txt` above). That is evidence that those models delegated without being asked. [INFERENCE]
- Local or open weight models (Qwen): I did not find an issue that names Qwen and the task tool. A search found one third party post saying local 7B models often do not handle the tool call protocol cleanly. Not found otherwise; searched web for "opencode subagent qwen task tool". [CLAIM https://medium.com/@coductor/opencode-and-the-multi-model-stack-route-tasks-to-the-model-best-for-each-d72970aa30b6]
- The V1 `model` handling is an area with prior complaints in other tools (Claude Code issue #5456 about subagents not inheriting a model). That is not an opencode issue. [CLAIM https://github.com/anthropics/claude-code/issues/5456]

## 12. Points that matter for a competing design

1. Fresh context, prompt text only. The parent's prompt is the whole interface. V2 shortened the parent guidance to one sentence about including context; V1 had seven usage notes. [SOURCE both files above]
2. The result is only the last assistant message text, joined, with a fixed fallback string when empty. No truncation, no structured output, no verification. [SOURCE session/subagent-completion.ts @2894a24]
3. Always background plus follow up by `sessionID`. The parent is woken by a synthetic user message each time the child goes idle. This adds one parent request per child report. [INFERENCE from deliver + wake, subagent-report.ts:147]
4. The step limit is soft: last step has tools disabled and a canned prompt asking for "what you did, what's left, and what to do next". Useful partial result behavior. [SOURCE llm.ts:48-49]
5. Child cache does not share with the parent (separate cache key, TODO in code).
6. Depth limit 2 and a read only `explore` that cannot spawn. Children cannot ask the user (`question` denied).
7. The agent list in the tool description is filtered by permission, so a parent never sees agents it may not call.
8. Docs and code disagree in three places (general can spawn, depth default, result tag). Trust the code.
