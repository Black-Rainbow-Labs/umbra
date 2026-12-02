# Umbra plan mode: does it help, and should Umbra have one (task-3157)

## Introduction

Umbra has no plan mode, no todo list tool and no read only mode. `docs/feature-comparison.md` lists
all three as left out on purpose, and no document records a measurement behind that choice. Claude
Code, opencode, Codex, Cursor, Cline, Roo Code, Gemini CLI, Goose and OpenHands all have a plan
mode. pi has none and its author says it never will. This document asks whether a plan mode would
make Umbra better, says what the published evidence and Umbra's own eval history show, and designs
the experiment that settles the question with Umbra's numbers.

The short answer today: the evidence does not support adding a planning step to every task, and it
does support testing two narrower things. The existing 61 task eval suite cannot measure either of
them, so the first job is to extend the evals. The implementation ticket builds the eval tier,
builds the candidates with every one of them turned off by default, measures them against Umbra as
it is and against pi on the local model, then against Claude Code on Haiku 5.5, and decides from the
numbers whether any candidate ships.

The two research reports this document is built from are committed beside it:
`tasks/umbra-plan-mode-research/web-research.md` (every source with its URL, and which claims were
not verified in a primary source) and `tasks/umbra-plan-mode-research/repo-audit.md` (file and line
citations for every statement about Umbra and its evals).

## What "plan mode" means in this document

Three different features are called plan mode. They have different evidence and are measured
separately here.

| Name here | What it is | Who has it |
|---|---|---|
| **Plan first** | The agent investigates without changing files, writes a plan, a person approves or corrects the plan, and then the agent carries it out | Claude Code, opencode, Codex, Cursor, Cline, Roo Code, Gemini CLI, OpenHands |
| **Plan tracking** | A list of steps with a status each, kept by the harness and sent to the model again during the work | Claude Code `TodoWrite`, Codex `update_plan`, Cursor to dos |
| **Planner model** | A stronger model writes the plan and a cheaper model carries it out | Claude Code `opusplan`, Gemini CLI, Aider architect mode, Cline, Roo Code, Goose |

## Findings

### What other harnesses do

| Harness | Enter | How read only is enforced | Plan is stored as |
|---|---|---|---|
| Claude Code | Shift+Tab, `/plan`, `--permission-mode plan`, or the model calls `EnterPlanMode` | Edits are refused until approval. Shell commands outside a read only set ask for approval | A Markdown file under `~/.claude/plans/`, attached again later by a reminder |
| opencode | Switch to the Plan agent | Permission rules deny `edit` outside the plan folder | The conversation. A file only when the person asks |
| Codex | `/plan`, Shift+Tab | A prompt only. `update_plan` returns an error while planning | A `<proposed_plan>` block in the reply |
| Gemini CLI | `/plan`, Shift+Tab, `--approval-mode=plan`, or the model calls `enter_plan_mode` | A policy file allows writes only to `.md` files in the plans folder | A Markdown file |
| Roo Code | Architect mode | Edits allowed only for Markdown files | Markdown |
| Cline | Plan and Act toggle | Plan cannot change files or run commands | The conversation |
| pi | None | None. The author suggests asking the agent to think first, and keeps a `PLAN.md` by hand | A file the person keeps |

No vendor publishes a measurement of its own plan mode. The approval dialog in Claude Code offers
"approve and clear planning context", which starts the work with only the plan in context.

### What the published measurements say

- **Plan tracking helped the weakest model and no other.** An ablation of harness parts
  (arXiv 2609.20804) removed the todo tool and the plan reminder and kept everything else. On
  SWE-bench Verified a 30B model fell from 25.2% to 13.6% without planning. The 120B, 128B and 550B
  models changed by 2.6, 0.4 and 2.0 points in the other direction, and none of those three changes
  was significant. For the 30B model the share of runs that ended with no edit at all fell from
  68.6% to 27.8% with planning. For the large models planning lowered cost by about 30%.
- **A bad plan is worse than no plan.** A study of 21,120 SWE-agent runs (arXiv 2604.12147) found
  that a standard plan raised the resolve rate for all four models, including Devstral small at
  24B, that an incomplete plan lowered it below the rate with no plan, and that sending the plan
  again every 5 steps raised both how closely the model followed the plan and how often it succeeded.
- **Models often do not follow the plan they wrote.** arXiv 2609.38108 measured that the declared
  plan structure survives in 22% to 45% of runs.
- **A planner model helps when the planner is clearly stronger.** Aider's architect mode raised its
  benchmark score by 3.1 to 10.3 points for most pairs in 2024, and QwQ 32B with Qwen Coder scored
  26.2% against 20.9% for QwQ alone. o3 with gpt-4.1 scored 78.2% against 81.3% for o3 alone. Aider
  says most of the gain comes from the second model writing the edit format correctly.
- **Extra thinking does nothing on simple tasks.** Anthropic's post on its think tool reports no
  gain for simple instructions and for tool calls that do not depend on each other.
- **Missed implicit requirements are a main cause of failure.** SWE-RPG (arXiv 2608.09072) scores
  clarification and plans as well as patches, and attributes 24.5% to 46.0% of failed runs to
  requirements the agent never recovered.
- **No benchmark scores plan mode.** SWE-bench Verified and Aider polyglot tasks are short. The
  benchmarks with long or open tasks (FeatureBench, LongCLI-Bench, NL2Repo-Bench, Terminal-Bench 2)
  are scored so low for a 27B model that a difference of a few points cannot be seen.

The arXiv papers from 2026 were read through a fetch tool by a research agent. Their model names
and numbers are quoted as the papers print them and were not checked a second way.

### What Umbra's own history says

- **The model already plans in its reasoning.** With thinking turned off the hard tier pass rate on
  the local model fell from 81.7% to 40.0% (E12). In the 65 largest replies, the model restates the
  requirements, works examples and drafts the code in its reasoning, in the second to fifth request
  of a cell (`tasks/umbra-hillclimb-4-tdd.md:59`).
- **The nearest experiments did not raise the pass rate.** A message sent when the model stops after
  a file change (E3) and a check of each requirement before the final reply (E32) did not raise the
  pass rate outside the noise. `requirement_check = "short"` (E42) fixed two tasks at about 2,500
  more reasoning tokens a cell and is on by default for the local model.
- **A prompt sentence failed where a harness check worked.** A sentence did not stop
  `json-cleanup-30` leaving the workspace (E24). A check in the harness did (E28).
- **The failures Umbra still has are dropped requirements and repeated or misplaced steps in long work.** "The
  model finishes without noticing one stated requirement" (`tasks/umbra-hillclimb-3-tdd.md:106`).
  `long-150-steps` put a line in the wrong place in 61 files and ran out of steps repairing them.
  `facts-report` read 30 files a second time and reached the step limit.
- **Claude Code on Haiku 5.5 did not plan with a tool in this suite.** In the 162 logs of run
  `cc-mem-14d8b16`, `TodoWrite`, `EnterPlanMode` and `ExitPlanMode` appear zero times.
- **Umbra is ahead of both comparison agents without any of this.** 91.3% against pi's 80.3% on the
  local model, and 95.6% against Claude Code's 90.2% on Haiku 5.5. On the hard tier Umbra is 3.3
  points behind Claude Code (90.0% against 93.3%), inside the 5.0 point band.

### Why the current evals cannot answer the question

- 51 of the 61 tasks pass 3 of 3 for both Umbra and Claude Code. A change can only show on about 8
  hard tasks and 6 compaction tasks.
- Every prompt is a complete specification, most with numbered requirements. None is ambiguous and
  none leaves a design choice to the agent.
- Every cell runs with stdin closed and `--yolo`. No task has a person who approves or corrects
  anything.
- Hard tasks take 6 to 17 requests on Haiku and 10 to 29 on the local model. The long tasks are
  loops over files with the loop written out in the prompt.
- 61 tasks at 3 reps resolve a difference of about 10 points. Two runs of the same build differed
  by 8.3 points on 48 cells.
- `crlf-python-multi-edit` fails every cell for every agent at a score of 0.91.

`tasks/umbra-hillclimb-3-tdd.md:461` already lists the missing task kinds: an ambiguous request, a
task where the first obvious fix fails, recovery from the agent's own broken edit, and a task of
more than 100 steps outside the compaction category.

### The answer so far

1. **A planning step on every task: no.** On tasks with a complete specification the model already
   plans in its reasoning, the nearest experiments did not help, and the published gain is limited
   to a 30B model that otherwise ended runs without editing. Umbra's local model does not have that
   failure. Expect no gain in pass rate and more requests. The experiment still measures this,
   because it is cheap and because the claim "we are doing well" rests on a suite that cannot see
   the cases a plan is for.
2. **Plan first with approval, as a mode a person chooses: probably yes, for a reason the pass rate
   does not measure.** The value is that a wrong reading of the request costs one read only turn and
   no edits. That value exists only on requests with more than one reasonable reading, and those are
   missing from the suite.
3. **Plan tracking on long work for the local model: the candidate most likely to raise a pass
   rate.** The published gain is for a model near the local model's size, sending the plan again
   has evidence behind it, and Umbra's remaining failures are of the matching kind.
4. **A planner model: measure only after 2 or 3 shows that the content of the plan matters.**

The implementation ticket turns these four expectations into measurements. Any of them can turn out
wrong.

## Goals and Non-Goals

### Goals

The goal is an answer backed by measurements, and an Umbra that matches or beats both comparison
agents on the new tasks. Finishing the steps of the opening plan below with a goal unmet is not
completion.

| # | Goal | Measured as |
|---|---|---|
| G1 | An eval tier that can see a planning effect | A `plan` tier of at least 24 new tasks. pi 1.3.0 on the local model passes between 30% and 70% of its cells. No task passes 10 of 10 or 0 of 10 for all three agents. Every check maps to a sentence in the prompt, a file in the workspace, or the scripted reply. The reference solution of every task passes `selftest` |
| G2 | The noise is known before any candidate is judged | Two runs of the unchanged build on the `plan` tier at 10 reps, with the difference between them recorded in the ledger as the band |
| G3 | An effect size for each candidate | For each of P1 to P4 below: pass rate, mean score, requests, prompt and completion tokens, wall time, files changed before approval, against P0, on the `plan` tier at 10 reps with a paired bootstrap 95% interval, and on the 61 task suite at 3 reps |
| G4 | Umbra matches or beats pi on the local model | On the `plan` tier and on the 61 task suite, Umbra's best configuration against pi's best configuration (plain, and with the planning prompt pi's author recommends): verdict `Umbra`, `equal` or a tie, on pass rate and on requests per passed task |
| G5 | Umbra matches or beats Claude Code on Haiku 5.5 | The same verdicts against the better of Claude Code plain and Claude Code with `--permission-mode plan` |
| G6 | A decision | Each candidate is shipped, shipped off by default, or removed, by the decision rule below, with the numbers in `evals/LEDGER.md` and `evals/STATUS.md` |
| G7 | Nothing changes for a session that does not plan | With every new setting at its default, the first request of a cell is the same bytes as in 1.0.0 (2,838 prompt tokens on Haiku) and the 61 task suite is inside the band of the 1.0.0 runs |

### Stall rule

When three candidates or three variations of one candidate in a row have not moved a goal, or when
the opening plan is finished with G4 or G5 unmet, the implementing agent asks Fable with the
`fable-advice` skill: everything tried with its numbers, what is still behind, and an open question
about what to try next, in order. It then works those directions. The ship or remove decision for
each candidate is also Fable's: the agent sends the numbers and the decision rule and follows the
answer. No decision waits on Jason.

### Non-Goals

- Sub agents, including sub agents that explore during planning.
- Hooks.
- A plan mode the model enters by its own choice. It is listed as a later direction and is not in
  the opening plan.
- Running SWE-bench Verified, FeatureBench or Terminal-Bench 2 in full. None scores plan mode, and
  the local model scores too low on the long ones for a difference to be visible. A subset of
  Terminal-Bench 2 is a later direction if the `plan` tier does not separate the candidates.
- An operating system sandbox. Read only enforcement here is a guard on command text plus a check
  for changed files, the same strength as the workspace guard, and the docs say so.
- Changing a default before the decision rule says to.

## Problem statement

A person who gives Umbra a request with two reasonable readings gets edits made on the reading the
model picked. The only tools they have are confirm mode, which asks about every command without
saying where the work is going, and typing "write a plan first" in the request, which works only
because the system prompt lets a reply with no command end the turn, and which the same system
prompt discourages with "Do not stop to describe a plan you could carry out". Nothing stops the
model from editing after it was asked to plan.

On long work the local model repeats steps or does them in the wrong place. The list of what is done and what is left exists only
in the conversation, and compaction summarizes it.

Umbra's docs tell people that plan mode and a todo list were left out to keep the loop small.
Nobody measured what that costs. The eval suite that says Umbra is ahead contains no task where
those features would matter, so "we are doing well" may be a statement about the suite.

## Architectural Overview

```mermaid
stateDiagram-v2
    [*] --> Working: request
    [*] --> Planning: /plan, --plan, ACP mode plan
    Planning --> Planning: read only command runs
    Planning --> Planning: write refused by the plan guard
    Planning --> PlanReady: reply with no command, saved as the plan file
    PlanReady --> Planning: person types a correction
    PlanReady --> Working: approve, plan stays in context
    PlanReady --> WorkingFresh: approve and clear context
    PlanReady --> [*]: cancel, or --plan-only
    WorkingFresh --> Working: new context holds the request and the plan
    Working --> Working: command runs, plan sent again when tracking is on
    Working --> [*]: reply with no command
```

```mermaid
flowchart LR
    subgraph ui [src/ui and src/cli.rs]
        CMD["/plan, --plan, --plan-only"]
        APPROVE["approval prompt"]
        HEADER["header row: planning"]
    end
    subgraph services [src/services]
        AGENT["agent_service: step loop"]
        PLAN["plan_service: state, plan file, messages"]
        GUARD["plan_guard_service: refuse writes"]
        COMPACT["compaction: keep the plan"]
        ACP["acp/session: mode plan, plan updates"]
    end
    subgraph repos [src/repositories]
        STORE["plan file beside the session file"]
    end
    subgraph models [src/models]
        STATE["PlanState, PlanSettings"]
    end
    CMD --> AGENT
    AGENT --> PLAN
    AGENT --> GUARD
    PLAN --> STORE
    PLAN --> APPROVE
    PLAN --> COMPACT
    ACP --> PLAN
    PLAN --> STATE
    AGENT --> HEADER
```

The design keeps Umbra's rule that a reply with no command ends the turn. In `Planning` the reply
that ends the turn is the plan. The harness saves it. The model needs no new tool to write a plan
and no tool to leave planning.

## Detailed Technical Sections

### Candidates

Every candidate is behind a setting that is off by default, so P0 sends the same bytes as 1.0.0.

| Id | Candidate | Code needed |
|---|---|---|
| P0 | Umbra 1.0.0 as it is | None |
| P1 | The request is prefixed with one paragraph asking for a plan before any change. This is what the docs recommend today | None. An eval adapter option |
| P2 | Plan first: read only investigation enforced by the harness, the plan saved, approval, then the work | `plan_service`, `plan_guard_service`, UI, CLI, ACP |
| P2c | P2 with "approve and clear context" | Part of P2 |
| P3 | Plan tracking: the harness keeps a step list and sends it to the model again during the work and after compaction | A `plan` tool or a checklist in the plan file, see below |
| P4 | Planner model: `Planning` runs on a different provider and model than the work | A `plan.model` setting. Built only if P2 or P3 shows that plan content matters |

P2 and P3 are independent and are measured alone and together.

### Components and Interfaces

**`src/models`**

- `PlanState { Off, Planning, Ready { path }, Executing { path } }`, held in the session and saved
  in the session file so resume and fork keep it.
- `PlanSettings`: `plan.guard = "enforce" | "prompt"`, `plan.tracking = "off" | "on"`,
  `plan.remind_every = <requests>`, `plan.model = <provider/model or empty>`. Each new key gets an
  entry in `src/models/settings_schema.rs`.
- `PlanState` is separate from `Mode`. `Mode` answers who approves each command (confirm, yolo,
  human). Planning ends by returning to the `Mode` the session already had.

**`src/services/plan_service.rs`** (new, free functions that take state as arguments)

- `enter_planning(session, request)`: sets `Planning` and returns the message sent with the
  request. The message says the model is planning for this request only, that it must not change
  files, what a plan contains (the reading of the request it chose, the files to change, the steps
  in order, how each step is checked, open questions), and that a reply with no command ends
  planning. It states that this replaces the instruction not to stop and describe a plan. The system
  prompt does not change, so the prompt cache and P0 are untouched. If the local model keeps
  following `system.jinja:26` over the message, the fallback is a branch in `system.jinja` rendered
  only for a session started with `--plan`.
- `save_plan(session, reply)`: writes the final reply to the plan file and sets `Ready`.
- `approve(session, choice)`: `Keep` adds a message "The plan is approved. Carry it out." and sets
  `Executing`. `Clear` starts a new context that holds the system prompt, the original request and
  the plan. `Revise(text)` sends the text and returns to `Planning`.
- `reminder(session, requests_since_last)`: with tracking on, returns the current plan text to add
  before the next model call every `plan.remind_every` requests. Queued user lines already use this
  path at `agent_service.rs:899`.
- `after_compaction(session)`: returns the plan text so the compacted context starts with it.

**`src/services/plan_guard_service.rs`** (new, modeled on `workspace_guard_service.rs`)

- While `Planning`, the `edit` tool call is refused with a message in the tool result. The tool
  stays in the tool list, so the request prefix and the cache do not change when planning starts or
  ends.
- A `bash` command is refused when its text has a write form: a redirection to a file, `tee`,
  `sed -i`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `git` subcommands that change the tree or the index,
  package installs, and the patterns the eval finds. Tests and builds are allowed, as in Codex.
- After each command while `Planning`, a changed files check runs: `git status --porcelain` when
  the folder is a repository, and a size and time listing for a folder of fewer than 2,000 files
  otherwise. A change is reported to the model in the tool result and counted. The harness never
  reverts a file.
- `plan.guard = "prompt"` turns both off, to measure whether enforcement is needed at all.

**`src/services/agent_service.rs`**

- `execute_untimed` (`:1391`) asks the plan guard before the existing dispatch.
- `step` (`:831`) calls `save_plan` when a reply ends the turn in `Planning`, and adds `reminder`
  output before a model call.
- `rebuild_tools` (`:255`) adds the `plan` tool only when `plan.tracking` uses a tool.

**Plan tracking, two forms to compare (P3)**

- P3a, a tool: `plan` takes the full list of steps with a status each (`pending`, `doing`,
  `done`). The harness stores it, shows it, sends it again, and sends ACP `plan` updates. Cost: a
  tool definition in every request.
- P3b, no tool: the plan file has a checklist. The harness sends the file again on the same
  schedule and asks the model to state which steps are done. Cost: none when off, less structure.

The ticket measures both. P3 also takes over a job `requirement_check = "short"` does now, so one
arm runs P3 with `requirement_check` off to see whether tracking replaces it at fewer tokens.

**`src/cli.rs` and `src/ui`**

- `/plan [request]` starts planning. `/plan` alone shows the saved plan. `/plan edit` opens it in
  `$EDITOR`. `--plan` starts a run in `Planning`. `--plan-only` prints the plan and exits 0.
- With no terminal, `--plan` approves its own plan and carries on. This is the form the headless
  evals run.
- The approval prompt offers approve, approve and clear context, revise, cancel.
- The header shows `planning` while the state is `Planning`.

**ACP (`src/services/acp/session.rs`)**

- `plan` is offered as a session mode beside `confirm` and `yolo`. Approval goes through the
  permission request the editor already answers. With tracking on, Umbra sends `plan` updates, which
  `docs/acp.md:113` says it does not send today. The implementing agent reads the current ACP
  specification for the expected messages before building this.

### The `plan` eval tier

At least 24 tasks in five groups, under `evals/tasks/plan/`, each with `task.json`, a workspace, a
hidden verifier and a reference solution, in the same form as the existing tasks.

| Group | Tasks | What a task is | What it can show |
|---|---|---|---|
| Goal features | 6 | A request of two to four sentences in a repository of 30 to 80 files. The hidden tests check what the repository itself states: how sibling features register, validate, document and report errors | Whether investigating before editing recovers implicit requirements |
| Scoped by the agent | 4 | "This module is too large. Split it." Checks: tests pass, no import cycles, a size limit per file, no copied function bodies | Whether a design step improves a result the agent must scope |
| Ambiguous with a scripted person | 6 | The request has one ambiguity with two reasonable readings. When the first turn ends, the runner sends a scripted reply. Two tasks approve, two correct the reading, two answer a question. The verifier scores the final state against the reply and counts files left over from the wrong reading | What plan first is for: wrong edits avoided, tokens spent on work that was thrown away |
| Long ordered work | 4 | 10 to 14 dependent steps where order matters, more than 60 requests on the local model, with no file loop. One runs in a 32,768 token window so compaction happens during the work | Whether tracking stops repeated and skipped steps, and whether the plan survives compaction |
| First fix fails | 4 | The obvious patch passes the visible tests and fails the hidden ones. The cause is in another module, or the agent must recover from its own broken edit | Whether reading before editing changes the outcome |

Controls are the existing suite: the 22 short tasks (bugfix, create, edit precision, navigate, large
output) measure what planning costs where it cannot help, and the hard tier of 20 checks for a loss.

**Runner changes (`evals/run.mjs`, `evals/agents/*.mjs`)**

- A scripted person: a `reply` field in `task.json` sent as the second phase when the first turn
  ends. The session tasks already run phases with resume for all three agents.
- A snapshot of the workspace at the end of each phase. `filesChangedBeforeReply` and
  `planGuardRefusals` become scorecard rows.
- Adapter options: Umbra `--plan`, `--plan-only`, tracking on. pi with the planning paragraph its
  author recommends and a `PLAN.md`. Claude Code with `--permission-mode plan` in the first phase and
  the normal permission mode on resume. The implementing agent confirms that Claude Code's plan mode
  works with `-p` before relying on this arm, and records what it found.
- `crlf-python-multi-edit` is resolved first: either the prompt states the test names the verifier
  wants or the verifier accepts the names the model writes. Until then it is left out of every
  comparison.

**Calibration.** As with the hard tier, tasks are calibrated on pi before any Umbra run touches
them: pi passes 30% to 70% of the tier's cells, and a task every agent always passes or always
fails is changed or replaced. A second agent that did not write the task reviews each verifier
against the prompt.

**Size of an effect the tier can see.** 24 tasks at 10 reps is 240 cells an arm. At a pass rate
near 50% the standard error of one arm is about 3.2 points, so a paired difference of about 8
points is visible. Screening runs use 3 reps on the tasks that separate the arms most. Any result
that decides G4, G5 or G6 is confirmed at 10 reps. On the local model a cell takes 85 to 350
seconds through one request slot, so one arm at 10 reps is about 10 to 14 hours.

### Data flows

```mermaid
sequenceDiagram
    participant P as Person or scripted reply
    participant U as Umbra
    participant G as Plan guard
    participant M as Model
    P->>U: /plan add CSV export
    U->>M: request and planning message
    loop investigate
        M->>U: bash: rg, cat, run tests
        U->>G: is this a write
        G-->>U: allowed
        U-->>M: output
    end
    M->>U: bash: sed -i ...
    U->>G: is this a write
    G-->>U: refused
    U-->>M: refused while planning, put it in the plan
    M->>U: reply with no command (the plan)
    U->>U: save the plan file, state Ready
    U->>P: show the plan, ask
    P->>U: revise: use the registry, do not add a flag
    U->>M: the correction
    M->>U: revised plan
    P->>U: approve
    U->>M: the plan is approved, carry it out
    loop work
        M->>U: commands and edits
        U-->>M: output, and the plan again every N requests when tracking is on
    end
    M->>U: final reply
```

### Risks

| Risk | What is done about it |
|---|---|
| The guard misses a write, for example a script that opens a file for writing | The changed files check reports it and the eval counts it. The docs say plan mode is not a sandbox |
| The guard refuses a read the model needs | `planGuardRefusals` is a scorecard row, and a refused command that changed nothing in a rerun is a guard bug |
| A weak plan makes the result worse than no plan, as arXiv 2604.12147 found | G3 measures P2 against P0 on the hard tier. A loss outside the band keeps P2 off by default and out of headless runs |
| The model writes a plan and does not follow it | Tracking sends the plan again. The verifier scores the final state, never the plan |
| Planning adds requests on easy tasks | Planning is only ever started by a person or a flag. The controls measure the cost |
| The new tasks favor Umbra because they were tuned on it | Calibration is on pi, and verifiers are reviewed against the prompt |
| A setting that is off still changes P0 | G7: a test that the first request of a default session equals the 1.0.0 bytes |
| Clearing context on approval loses something the work needs | P2c is measured against P2 on the long ordered tasks before it is offered |
| The local model serves one request at a time and other tickets use it | The agent reads the tickets in flight before a run, says on its ticket what it is running, and runs local arms one at a time |

### Decision rule (G6)

Applied to each candidate after its 10 rep confirmation, with the band from G2.

| Outcome | Result |
|---|---|
| P2 changes zero files before approval in every cell, its final pass rate on the ambiguous group is at or above P0's, and G7 holds | Plan first ships as a mode a person chooses. Headless `--plan` ships with it |
| P2 also raises the pass rate on the whole `plan` tier with a 95% interval above zero, and loses nothing outside the band on the 61 tasks | Fable is asked whether any automatic use is justified. Nothing becomes automatic without that answer |
| P3 raises the pass rate on the long ordered group or the hard tier with a 95% interval above zero for a provider, and requests per passed task do not rise outside the band | Tracking ships and is on by default for that provider, the way `requirement_check` is set by provider today |
| P3 helps only inside the band | Tracking ships off by default, or is removed if it adds a tool definition to every request |
| A candidate lowers the pass rate outside the band, or meets none of the rows above | Its code is removed. The eval tier and the result stay. `docs/feature-comparison.md` states the measured reason |
| G4 or G5 is unmet after the candidates are judged | The stall rule applies. The ticket is not done |

Whatever ships updates `docs/modes.md`, `docs/feature-comparison.md`, `docs/product-overview.md`,
`docs/acp.md`, `docs/command-line.md`, `docs/configuration.md`, `docs/terminal.md`, the chapter on
umbra.ing, and goes out in a minor release.

### Opening plan for the implementation ticket

1. Baseline: run P0, pi and Claude Code on the 61 tasks only if the 1.0.0 runs on disk are not
   usable as they are. Resolve `crlf-python-multi-edit`.
2. Build the runner changes and the 24 tasks. Calibrate on pi. Review the verifiers.
3. Run P0, pi and Claude Code on the `plan` tier twice at 10 reps. Record the band (G1, G2).
4. Run P1 (no code) and the pi and Claude Code planning arms. This says how much a prompt alone
   gets, before any Rust is written.
5. Build P2 and P3 behind settings that are off. Add the integration tests below.
6. Local model: screen P2, P2c, P3a, P3b and P2 with P3 at 3 reps. Write down what each result says
   about the cause before starting the next. Hill climb the wording, the reminder interval and the
   guard. Confirm the best at 10 reps against P0 and pi (G3, G4).
7. Haiku 5.5: the same against Claude Code plain and Claude Code in plan mode (G5).
8. P4 only if step 6 or 7 shows plan content matters: Haiku plans and the local model works.
9. Apply the decision rule with Fable. Ship or remove. Update the docs, the ledger and the status
   page.

Later directions when the stall rule applies, for Fable to order: a plan mode the model enters by
itself on a long request, a reminder when 75% of the step limit is used, a message after two
identical failures (both from `tasks/umbra-hillclimb-3-tdd.md:367`), and a Terminal-Bench 2 subset.

## Alternatives Considered

| Option | For | Against |
|---|---|---|
| Add nothing and keep "ask for a plan in the task" | Smallest loop. Umbra is ahead of both agents today | The lead is measured on a suite with no ambiguous or scoped task. Nothing stops edits after a request to plan. This is arm P1, so it gets measured |
| Copy Claude Code: `ExitPlanMode` tool, plan file the model writes, Explore sub agents | Familiar to users | Two new tools and sub agents in a harness whose results come from a small loop. A reply with no command already ends a turn in Umbra, so the tool is not needed |
| Prompt only planning, as Codex does | No guard to maintain | Umbra's own E24 and E28 show a sentence failing where a harness check worked on the local model. Kept as `plan.guard = "prompt"` so it is measured |
| Remove `edit` from the tool list while planning | The model cannot call what it cannot see | Changing the tool list changes the start of the request, so the whole conversation is read without the cache once on entry and once on exit |
| Make `plan` a fourth `Mode` value | One picker | `Mode` says who approves commands. Planning must return to confirm or yolo afterwards, so it would have to remember the mode it replaced |
| An allow list of read only commands | Stronger than a list of write forms | Refuses tests and builds, which the model needs to plan a fix |
| Judge candidates on SWE-bench Verified or Terminal-Bench 2 | Public numbers | No ambiguity, no approval step, days of local model time, and too few passing cells at 27B to see a few points |
| Score plans with a model as judge | Direct measure of plan quality | Published results say plan quality and success are weakly related. The suite has no model judge and scores final state only |

## Testing strategy

Integration tests run the real binary with a scripted model, in `tests/`, as the existing ones do.

| Test | File | Checks |
|---|---|---|
| A default session is unchanged | `tests/agent_loop.rs` | With no plan setting, the first request body equals a stored 1.0.0 body |
| Planning refuses an edit | `tests/agent_loop.rs` | A scripted `edit` call during planning gets the refusal text and the file is unchanged |
| Planning refuses each write form in bash | `tests/agent_loop.rs` | One case for each form in the guard, and one for each read form that must pass, including a test run |
| A change the guard missed is reported | `tests/agent_loop.rs` | A scripted `python -c` that writes a file produces the changed files message in the next tool result |
| The reply that ends planning is saved | `tests/agent_loop.rs` | The plan file holds the reply, and the state is `Ready` in the session file |
| Approve, revise, clear and cancel | `tests/fullscreen.rs` | Each answer to the approval prompt produces the expected next request. After clear, the request holds the system prompt, the original request and the plan only |
| `--plan` with no terminal carries on, `--plan-only` exits | `tests/cli.rs` | Exit codes, and that `--plan-only` leaves the workspace unchanged |
| The plan survives compaction, resume and fork | `tests/agent_loop.rs` | The first request after each contains the plan text |
| The plan is sent again on schedule | `tests/agent_loop.rs` | With `plan.remind_every = 5`, requests 6 and 11 contain it and the others do not |
| ACP mode and plan updates | `tests/acp.rs` | `session/set_mode plan` is accepted, approval arrives as a permission request, and `plan` updates are sent when tracking is on |
| Every new setting has a schema entry and a docs line | `tests/documentation.rs` and the existing schema test | Already enforced for any new key |
| Eval runner | `node evals/run.mjs selftest --category plan` | Every reference solution passes, and a solution built on the wrong reading fails each ambiguous task |

The eval runs in the opening plan are the acceptance test for G1 to G7. Test files for anything
outside `tests/` and `evals/` go in `qa-pumice/`.
