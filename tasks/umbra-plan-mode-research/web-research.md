# Plan mode research for Umbra (web evidence)

Gathered 2026-12-01. "Unverified" means the claim came from a search snippet or a secondary source and was not read in a primary source. Several arXiv ids below (26xx.xxxxx) were read through a fetch tool of the abstract page or HTML; model names inside those papers (for example "Nemotron-3 550B") are quoted as the paper reports them and were not independently checked.

## Part A. How each harness implements plan mode

### Claude Code
1. Enter and leave: Shift+Tab, `/plan` prefix on a prompt, or `claude --permission-mode plan`. Leave with Shift+Tab, or approve the plan, which switches the permission mode. Approval options: auto mode / auto-accept edits, manually approve edits, keep planning, and an optional "approve and clear planning context" option. Ctrl+G opens the plan in an editor. Source: https://code.claude.com/docs/en/permission-modes.md
2. Enforcement: permission denial. Docs: "Claude reads files, runs shell commands to explore, and writes a plan, but does not edit your source." Edits stay blocked until approval. Shell commands outside the built-in read-only set prompt for approval (or go to a classifier in auto mode). The Plan sub-agent additionally has Edit, Write, NotebookEdit and the Agent tool removed (tool removal), per the extracted agent definition: https://github.com/Piebald-AI/claude-code-system-prompts/blob/main/system-prompts/agent-prompt-plan-mode-enhanced.md (community extraction of the shipped prompts, not an Anthropic page).
3. Plan artifact: a markdown file, by default under `~/.claude/plans/` (or `plansDirectory`). `ExitPlanMode` takes no plan argument; it reads the file. Extracted tool description: "This tool does NOT take the plan content as a parameter - it will read the plan from the file you wrote." A reminder named "Plan file reference" re-attaches the plan: "A plan file exists from plan mode at: ... If this plan is relevant to the current work and not already complete, continue working on it." That suggests the plan is re-injected after compaction (inference, unverified). Sources: https://github.com/Piebald-AI/claude-code-system-prompts/blob/main/system-prompts/system-reminder-plan-file-reference.md
4. Different model: yes. `opusplan` alias: "uses opus during plan mode, then switches to sonnet for execution". https://code.claude.com/docs/en/model-config.md. The Plan sub-agent has `model: "inherit"`.
5. Prompt text (extracted, version 2.1.173): "In plan mode, you should: 1. Thoroughly explore the codebase ... 6. When ready, use ExitPlanMode to present your plan for approval. Remember: DO NOT write or edit any files yet. This is a read-only exploration and planning phase." Plan sub-agent: "=== CRITICAL: READ-ONLY MODE - NO FILE MODIFICATIONS === ... You do NOT have access to file editing tools - attempting to edit files will fail." Exit reminder: "You have exited plan mode. You can now make edits, run tools, and take actions." The 5-phase prompt says to launch up to N Explore sub-agents in parallel and "Use 1 agent when the task is isolated to known files ... a small targeted change". The EnterPlanMode tool is available to the model for ambiguous tasks. Sources: Piebald-AI repo files system-reminder-plan-mode-is-active.md, system-reminder-plan-mode-is-active-5-phase.md, system-reminder-exited-plan-mode.md.
   TodoWrite: separate tool. Reminder text: "The TodoWrite tool hasn't been used recently. If you're working on tasks that would benefit from tracking progress, consider using the TodoWrite tool ... Also consider cleaning up the todo list if has become stale ... This is just a gentle reminder - ignore if not applicable." https://github.com/Piebald-AI/claude-code-system-prompts/blob/main/system-prompts/system-reminder-todowrite-reminder.md
6. Measurement: none published by Anthropic found. Third party only (see Part B).

### opencode (sst/opencode, now anomalyco/opencode)
1. Two primary agents, Build and Plan, switched by the user (Tab key; the docs page I fetched did not state the key, unverified). https://opencode.ai/docs/agents/ . Docs: plan "Explores and plans without editing normal project files. It may write OpenCode plan files when asked, and shell commands remain permission-controlled."
2. Enforcement: permission denial plus a prompt. Current source (packages/core/src/plugin/plan.ts) pushes `edit * deny`, `edit <plan dir>/* allow`, `question * allow`, and rewrites a blocked edit into: "Cannot use ${tool} to modify files outside the Plan directory". https://raw.githubusercontent.com/anomalyco/opencode/dev/packages/core/src/plugin/plan.ts
3. Artifact: a plan file is optional and only "when the user explicitly asks"; default is discussion in the conversation. Plan directory is `~/.opencode/plan`. Compaction survival: not stated.
4. Different model: an agent can have its own model in agent config (general opencode feature, not verified for plan specifically).
5. Prompt text from current source: "You are in Plan mode. Discuss the plan with the user directly in the conversation. Do not create or update plan files unless the user explicitly asks you to ... You remain in Plan mode until the user switches agents. If the user asks you to implement changes, do not do so. Tell them they need to switch agents." On deselect: "You are no longer the Plan agent, so you are NO LONGER in Plan mode." An older reminder began "CRITICAL: Plan mode ACTIVE - you are in READ-ONLY phase. STRICTLY FORBIDDEN: ANY file edits, modifications" (quoted in https://github.com/anomalyco/opencode/issues/3991; I could not retrieve the full old plan.txt).
6. Measurement: none found.

### pi (badlogic/pi-mono, Mario Zechner)
Position, from https://mariozechner.at/posts/2025-11-30-pi-coding-agent/ : "pi does not and will not have a built-in plan mode." Instead: "Telling the agent to think through a problem together with you, without modifying files or executing commands, is generally sufficient." He keeps a PLAN.md on disk because "I need observability for planning and I don't get that with Claude Code's plan mode." On todos: "pi does not and will not support built-in to-dos" because "to-do lists generally confuse models more than they help"; he uses a TODO.md with checkboxes maintained outside. Read-only is optional: `pi --tools read,grep,find,ls`, "You won't be happy with that though." Sub-agents: no dedicated tool, "an anti-pattern in my book" for parallel feature work. README (https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent) says pi "skips features like sub-agents and plan mode" and offers extensions. No measurement; the todo claim is an opinion. Plan mode is enforced by nothing (prompt convention, or user chosen tool set).

### OpenAI Codex CLI
1. `/plan [description]` slash command, Shift+Tab cycles Default and Plan mode. When a plan is proposed the CLI asks "Implement this plan?" with implement, stay in plan, or implement in a fresh thread. Source: slash command docs https://developers.openai.com/codex/cli/slash-commands.md (redirected to learn.chatgpt.com; I read this through a search summary, third party blogs conflict on the rollout version: v0.93 or v0.94, unverified).
2. Enforcement: the primary source is a prompt. Template https://github.com/openai/codex/tree/main/codex-rs/collaboration-mode-templates/templates/plan.md: "You are in Plan Mode until a developer message explicitly ends it. Plan Mode is not changed by user intent, tone, or imperative language. If a user asks for execution while still in Plan Mode, treat it as a request to plan the execution, not perform it." Allowed: reading, static analysis, "Tests, builds, or checks that may write to caches or build artifacts ... so long as they do not edit repo-tracked files". Not allowed: editing files, formatters, patches, migrations. `update_plan` "will return an error" in plan mode (that part is tool level). I found no statement that the sandbox blocks writes in plan mode (sandbox profile `:read-only` exists separately).
3. Artifact: a `<proposed_plan>` block in the final message, not a file. `update_plan` is a separate checklist/progress tool: "`update_plan` is a checklist/progress/TODOs tool; it does not enter or exit Plan Mode." Survival across compaction: not verified.
4. Different model: not found for plan mode.
5. Key sentence: plan must be "**decision complete**, where the implementer does not need to make any decisions." Phase 1: "Eliminate unknowns in the prompt by discovering facts, not by asking the user." "Before asking the user any question, perform at least one targeted non-mutating exploration pass".
6. Measurement: none found.

### Cursor
Shift+Tab, may be suggested for complex tasks. Plan is a Markdown file with file paths and code references, editable inline including to-dos, savable in the repo. Blog gives no figures: team has "seen this significantly improve the code generated." Enforcement not described. https://cursor.com/blog/plan-mode

### Cline (Plan/Act)
Manual toggle. Plan mode "cannot modify any files or execute commands" (docs; mechanism not stated, in Cline's design this is a tool set difference). Separate models per mode: "Use different models for Plan and Act" setting, docs suggest a stronger reasoning model for planning. Artifact: no built-in file; docs suggest asking for a markdown summary and a todo list. Context carries over between modes. https://docs.cline.bot/features/plan-and-act . No measurement found.

### Roo Code (Architect)
Switch by dropdown, `/architect`, Ctrl+. or a model-suggested switch. Architect has "read, mcp, and restricted edit (markdown files only)" (tool/permission restriction). Each mode remembers its last used model, so Architect can use a different model. https://roocodeinc.github.io/Roo-Code/basic-usage/using-modes . No measurement found.

### Aider (architect/editor)
Entered with `--architect` or `/architect`; not a read-only mode but a two model pipeline. Architect "describes how to solve the coding problem" in free text, Editor turns it into edits. Artifact: the architect's message, passed once to the editor. Different model is the point. Source and numbers: https://aider.chat/2024/09/26/architect.html (old Aider code editing benchmark, 133 Exercism Python exercises, per my recollection, count not on the fetched page):

| Architect | Editor | Pass rate | Same architect alone |
|---|---|---|---|
| o1-preview | o1-mini or deepseek (whole) | 85.0% | 79.7% |
| claude-3.5-sonnet | claude-3.5-sonnet (diff) | 80.5% | 77.4% |
| gpt-4o | gpt-4o (diff) | 75.2% | 71.4% |
| o1-mini | deepseek (whole) | 71.4% | 61.1% |
| gpt-4o-mini | gpt-4o-mini (whole) | 60.2% | 55.6% |

Polyglot (225 Exercism exercises, 6 languages), https://aider.chat/2025/01/24/r1-sonnet.html : R1 architect + Sonnet editor 64.0%; o1 61.7%; R1 alone 56.9%; Sonnet alone 51.6%. "o1 paired with Sonnet did not beat o1 alone, and other editor models did not improve o1 or R1 over their solo scores." The current leaderboard https://aider.chat/docs/leaderboards/ lists o3 (high) + gpt-4.1 at 78.2% versus o3 (high) alone 81.3% (architect pairing is worse), and QwQ-32B + Qwen 2.5 Coder Instruct 26.2% versus QwQ-32B alone 20.9% (a 32B model result, a gain of 5.3 points). Aider's stated reason for the benefit is that reasoning models are poor at emitting edit formats, so the pairing fixes formatting; this is not evidence for plan quality.

### Gemini CLI
Enter: `enter_plan_mode` tool the model can call, Shift+Tab, `/plan [goal]`, `--approval-mode=plan`. Exit: approve plan (starts implementation), Shift+Tab, or `exit_plan_mode`. Enforcement: policy engine (`plan.toml`): read tools allowed, `write_file` and `replace` allowed only for `.md` files in the plans directory (`~/.gemini/tmp/<project>/<session-id>/plans/`). Model routing: with an auto model, a Pro model plans and a Flash model implements after approval (`general.plan.modelRouting`). Docs banner says Gemini CLI was replaced by Antigravity CLI on 2026-06-18. https://geminicli.com/docs/cli/plan-mode/ . No measurement found.

### Amp
No plan mode found. It has an `oracle` tool: "a read-only subagent" running OpenAI o3, slower and more expensive than the main agent, which must be explicitly prompted to consult it; example use is planning a refactor. https://ampcode.com/news/oracle . A todo tool (`todo_write`) appears only in community extracted prompts (unverified). No measurement.

### Goose
`/plan` command in the CLI with a separate planner model via `GOOSE_PLANNER_PROVIDER` and `GOOSE_PLANNER_MODEL`, falling back to the default model; a `plan.md` prompt template. https://goose-docs.ai/docs/guides/creating-plans (I could only read it through a search summary, the page fetch returned empty). A Goose blog says Lead/Worker mode was replaced by planning mode; the docs still list Lead/Worker (conflict unresolved). Enforcement and artifact: unverified. No measurement.

### OpenHands
Planning Agent (beta, March 2026) toggles Plan Mode and Code Mode; Plan Mode writes `PLAN.md` into the workspace, the plan is then run in Code Mode. https://openhands.dev/blog/openhands-product-update---march-2026 . The SDK planning preset keeps state in PLAN.md through a `PlanningFileEditorTool` (from an arXiv summary, https://arxiv.org/pdf/2607.20709, unverified). Enforcement mechanism not read. No measurement found.

## Part B. Evidence on whether a planning step helps

| Source | Measured | Numbers | Model size |
|---|---|---|---|
| An Empirical Study of Harness Design for Coding Agents, https://arxiv.org/html/2609.20804v1 | Remove the `update_plan` todo tool, plan reminder and per turn plan injection; everything else fixed. SWE-Bench Verified (500 tasks), Terminal-Bench 2.1 (89 tasks) | See table below | Nemotron-3 30B, 120B, 550B, Mistral-Medium-3.5-128B |
| From Plan to Action: How Well Do Agents Follow the Plan?, https://arxiv.org/html/2604.12147 | SWE-agent, 21,120 trajectories, 8 plan variants, SWE-bench Verified (497) and Pro (266 Python) | No plan lowers resolve rate for all four models (exact rates only in figures). Some tasks (11 to 34 per model) resolve only without the plan. "A subpar or incomplete plan hurts more than no plan at all." Reminding the plan every 5 steps raised compliance and success. Compliance correlated with success for Devstral-small (p=1e-5) and DeepSeek-R1 (p=0.032), not significantly for DeepSeek-V3 (p=0.60) or GPT-5 mini (negative, p=0.285). Compliance fell about 13% on Pro | GPT-5 mini, DeepSeek-V3, DeepSeek-R1, Devstral-small (24B; others not stated) |
| Do LLM Agents Execute the Plans They Declare?, https://arxiv.org/abs/2609.38108 | Plan+ReAct versus pattern specific executors | Plan+ReAct keeps declared structure in only about 22 to 45% of trajectories; SWE-bench Verified success 0.36 to 0.44 with pattern specific executors; ALFWorld 0.48 to 0.92. A search summary said plan quality and success are weakly correlated (|r| <= 0.181), unverified | Three LLMs, not named on the abstract page |
| LongCLI-Bench, https://arxiv.org/abs/2602.14337 | 20 long horizon CLI tasks; plan injection and interactive guidance versus self correction | Best agents below 20% pass; plan injection and guidance "significantly higher" than self correction. A search snippet gave 58.3% with plan injection versus 55.0% self correction on Claude Opus 4.6 (unverified, not in the abstract). Plan injection is a human supplied plan, not plan mode | Not stated |
| Plans Work in Mysterious Ways, https://arxiv.org/abs/2607.23670 | Plan Mode versus no plan for spreadsheet agents, N=24 within subjects user study | Similar task outcomes; less refinement; better perceived collaboration | Not stated |
| Self-planning Code Generation, https://arxiv.org/abs/2303.06689 | Plan then implement, Pass@1 on function level benchmarks | Up to 25.4% relative over direct, up to 11.9% over chain of thought. A search summary reported the effect shrinks on smaller models | Sizes not on the abstract page |
| Anthropic think tool, https://www.anthropic.com/engineering/claude-think-tool | A scratchpad "think" tool, tau-bench | Airline pass^1: think + prompt 0.584 vs baseline 0.332 in the table (text says 0.570 vs 0.370, the page is inconsistent); extended thinking 0.412. Retail: think 0.812, extended 0.770, baseline 0.783. SWE-bench: about 1.6% average improvement (n=30 vs 144). "Does not offer any improvements" for non sequential tool calls and simple instruction following; adds prompt length and output tokens | Claude 3.7 Sonnet (size not public) |
| Agentless, https://arxiv.org/abs/2407.01489 | Fixed three phase pipeline (localize, repair, validate), no model chosen actions | 32.00% on SWE-bench Lite at about $0.70 per issue; argues complex agents may be unnecessary | LLM not on the abstract page |
| Building effective agents, https://www.anthropic.com/engineering/building-effective-agents | Guidance only | "Prioritize transparency by explicitly showing the agent's planning steps"; "only increasing complexity when needed"; orchestrator-workers suits coding changes across many files | n/a |
| Effective harnesses for long-running agents, https://anthropic.com/engineering/effective-harnesses-for-long-running-agents | Initializer agent writes a feature list file; later sessions pick one item | Qualitative, no ablation found. JSON chosen over Markdown because models corrupt it less (secondary source, unverified) | n/a |
| Planning-Coding Separation, https://arxiv.org/abs/2611.04320 | Planner and coder pairs for code generation | "Almost all planner-coder combinations are as competitive as using the same LLM for planning and coding"; large planner with much smaller coder "can sometimes be as competitive" | Not on the abstract page |
| Can Small Agents Collaborate to Beat a Single LLM?, https://arxiv.org/abs/2601.11327 | Small multi agent system, retrieval and reasoning tasks (not coding) | Reasoning at the orchestrator gives the largest gains, in sub-agents limited or negative | Small models, sizes not on the page |
| ADaPT (search summary of https://arxiv.org/pdf/2311.05772) | Planner plus executor on ALFWorld | GPT-3.5 planner lifted a LLaMA-2-70B executor 20.4 to 43.3 (unverified) | 70B |
| Plan-and-Act, https://arxiv.org/abs/2503.09572 | Planner/executor on web tasks | 57.58% WebArena-Lite, 81.36% WebVoyager text only | Not stated |

Harness design ablation (planning on / off, success rate percent, T4 128k full tools):

| Model | SWE-Bench Verified | Terminal-Bench 2.1 |
|---|---|---|
| Nemotron-3 30B | 25.20 / 13.60 (+11.6, the only significant cell) | 13.48 / 8.99 (+4.5) |
| Nemotron-3 120B | 44.00 / 46.60 (-2.6) | 28.09 / 28.09 (0.0) |
| Nemotron-3 550B | 65.80 / 67.80 (-2.0) | 44.94 / 46.07 (-1.1) |
| Mistral-Medium-3.5-128B | 68.60 / 69.00 (-0.4) | 37.08 / 39.33 (-2.2) |

Further facts from that paper: for the 30B model on SWE-Bench, median trajectory was 40 turns with planning and 5 without; runs that ended without any edit fell from 68.6% to 27.8% with planning. Cost for 30B rose (SWE $0.02 to $0.09, Terminal $0.08 to $0.14). For 550B and Mistral on SWE-Bench, planning cut cost about 30% and shortened median runs (108 to 74 turns for 550B) through fewer post edit verification turns. The "plan" here is a todo list tool with injection every turn, not a read-only plan mode with approval.

Evidence that planning hurts or does nothing: the harness paper (small negative success deltas for the three larger models, none significant; +75% cost for the 30B model on Terminal-Bench), the Plan to Action paper (a bad plan is worse than none; added plan phases caused tool call failures, for example 413 instances for DeepSeek-R1 with a change summary phase), the declared plan paper (plans are often not followed), the think tool post (no help on simple or non sequential tasks), and Aider (o1 + Sonnet and o3 + gpt-4.1 below the solo model). I did not find a paper that measures over-planning cost on easy tasks as a separate result.

Third party claims, not rigorous: Cheesecake Labs blog says plan mode ran 20 to 35% cheaper in tokens (anecdotal, https://cheesecakelabs.com/blog/plan-mode-claude-code/); a DEV Community post reports 20/20 versus 17/20 on one toy task (https://dev.to/tappers_/why-claude-codes-plan-mode-works-interleaved-read-write-loops-vs-a-two-phase-read-only-plan-lock-2g31). I found no controlled study of Claude Code's own plan mode.

Gaps: I did not read SWE-agent ablations, MASAI, AutoCodeRover, CodePlan, Plan-and-Solve, or OpenHands CodeAct papers for planning ablations, so nothing is claimed about them.

## Part C. Benchmarks

No benchmark found that scores plan mode itself (entering, staying read only, approval). Closest: SWE-RPG (https://arxiv.org/abs/2608.09072), 163 tasks from 31 Python and Java repositories (113 bug fixes, 50 features), scores requirement clarification and implementation plans against validated ground truth, then the patch by executable tests; three agents (Claude Code, Codex, OpenCode) with six LLMs averaged 31.5% resolved; failing to recover implicit requirements caused 24.5 to 46.0% of runs failing. License not checked. The Agent Planning Benchmark (https://arxiv.org/html/2606.04874) compares direct and plan first execution on ToolSandbox and tau2-bench; not coding (details unverified).

| Benchmark | Tasks | Scoring | Planning relevant | Local model feasible | License |
|---|---|---|---|---|---|
| SWE-bench Verified | 500 (one paper says 161 of 500 are trivial) | Hidden unit tests, fail to pass and pass to pass | Low: mostly one issue, few files | Yes, but long (harness paper ran 4 models, 30B resolved 13.6 to 25.2%) | MIT (harness repo princeton-nlp/SWE-bench); dataset license not checked |
| SWE-bench Pro | 1,865 problems, 41 repos (public set; paper count) | Unit tests | Medium: larger multi file patches | Heavy | Repo scaleapi/SWE-bench_Pro-os is MIT; dataset license not checked |
| Terminal-Bench 2.0 | 89 | Per task tests in containers; top agents under 65% | Medium: multi step shell tasks | Feasible with Harbor, containers needed | Apache 2.0 (terminal-bench and harbor repos) |
| Aider polyglot | 225 Exercism exercises, 6 languages | Unit tests, two attempts | Low: single exercise | Yes, fast, used for 32B QwQ | Apache 2.0 (aider repo); exercises are Exercism content, license not checked |
| FeatureBench | 200 tasks, 24 repos, 3,825 environments (v1) | Executable tests; Claude 4.5 Opus got 11.0% vs 74.4% on SWE-bench | High: feature level, multi file | Hard, scores very low | Not checked |
| LongCLI-Bench | 20 | Fail to pass and pass to pass plus step scores; agents under 20% | High | Small, feasible | Not checked |
| NL2Repo-Bench | 104, inputs about 19k tokens | Upstream pytest suite; best agents below 40% | High: empty workspace | Very hard for local | Not checked |
| Commit0 | 54 Python libraries | Unit tests on library with signatures given | Medium | Heavy | MIT (repo) |
| DevBench / ProjectEval | about 22 and 20 projects (secondhand count from ProjectEval's table) | Staged / UI and test checks | High | Small count | Not checked |
| SWE-Lancer | over 1,400 Upwork tasks, $1M payouts; Diamond split about 502 tasks (unverified) | Human style end to end tests and payout | Some | Heavy | openai/frontier-evals repo MIT |
| METR HCAST | 189 tasks; only 11 task families released | Success per task, human calibrated times | High but tasks withheld | Not runnable in full | Not checked |

Notes: SWE-bench Verified, Aider polyglot, Terminal-Bench 2 and SWE-bench Pro are what Part B papers actually used. The harness paper shows planning effect is visible on SWE-bench Verified only for the weakest model. Only Terminal-Bench, FeatureBench, NL2Repo and LongCLI have tasks long enough that planning might matter, and most local 27B models score low on them, which limits statistical power. The 20 and 89 task suites cannot show differences of a few points (the harness paper marked only the +11.6 cell significant).

## Part D. Synthesis

Where planning helps: the weakest models. The only significant success gain in a direct ablation is the 30B model on SWE-Bench Verified (+11.6 points), where the plan scaffold kept the model from ending runs without any edit (68.6% to 27.8%). Devstral-small (24B) compliance with a plan correlated with resolution (p=1e-5) in the Plan to Action paper, and a standard plan beat no plan for all four models there. Long, multi file, ambiguous tasks (FeatureBench style, LongCLI style) are the places the papers say a plan or human supplied plan matters; SWE-RPG found missed implicit requirements the main failure cause (24.5 to 46.0%). Separate planner and executor: Aider shows gains for most pairings (+3.1 to +10.3 points in 2024, +7.1 for R1+Sonnet, +5.3 for QwQ-32B+Qwen Coder) mostly because the executor handles edit formatting; there are also pairings that lose to the solo model (o1+Sonnet, o3+gpt-4.1). The planning-coding separation paper says most combinations match a single model.

Where it does not help: stronger models (120B and above), where success moved by -2.6 to +0.0 and none significant, and the benefit becomes lower cost (about 30% on SWE-Bench for 550B and 128B) through fewer verification turns. Easy and single step tasks (think tool post). A poor plan is worse than none (Plan to Action). Declared plans are often not followed (22 to 45% structure kept). Plans can add cost for weak models (+75% on Terminal-Bench for 30B).

Design choices and the evidence behind each:
- Read only enforcement: no paper isolates it. Harness choices vary: permission denial (Claude Code, opencode, Gemini), prompt only (Codex, pi). Evidence for or against enforcement is not available.
- Plan stored as a file: no ablation. Rationale from sources is observability (Zechner), user editing (Cursor, Claude Code Ctrl+G), and surviving resets (Claude Code re-attaches the plan file; Anthropic long running harness uses files). Treat as design reasoning, not measured.
- Todo list re-injection: the best evidence. The harness paper's injection of the plan before every turn, and the Plan to Action finding that reminding every 5 steps raised compliance and success. Zechner's claim that todos "confuse models more than they help" is unmeasured and conflicts with the 30B result, though his models are not the 30B Nemotron.
- User approval gate: no measurement of its effect on success. Anthropic advises showing planning steps for transparency; the spreadsheet study found less refinement with a plan mode in a human study (N=24, outcomes similar).
- Separate planner model: supported by Aider, ADaPT (summary) and Claude Code `opusplan`/Gemini routing as shipped features, with mixed results and the caveat that the planner must be stronger. For a local 27B model with a hosted option the evidence supports a strong planner and weak executor only when the planner is clearly stronger; same model planning and executing shows no measured gain at the 120B+ scale.

Implication for Umbra (Qwen class about 27B): a 27B model sits between the 30B case (gain) and the 120B case (none), so a gain is plausible but not established; the only way to know is to run SWE-bench Verified or Terminal-Bench 2 with the plan scaffold on and off with enough tasks to see a difference of about 5 points, noting the harness paper needed 500 tasks to mark one cell significant.
