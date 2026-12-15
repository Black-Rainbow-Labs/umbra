# Umbra documentation

This folder holds the reference pages for Umbra. Each page covers one feature and can be read on
its own.

To learn Umbra step by step, with pictures and clips of the real program, read the documentation at
[umbra.ing/docs](https://umbra.ing/docs). The pages here are for looking
things up, and they describe the same release.

The tables below list the pages in reading order for someone who has used a coding agent such as
Claude Code or Codex. Start with what Umbra is, then the terms, then how to run it, then how the
loop works. To find one answer quickly, such as how to add an API key or where sessions are kept,
open [Common questions and troubleshooting](troubleshooting.md).

`cargo test --test documentation` fails when a page in `docs/` is missing from this index, a
relative link or an anchor does not exist, or a page breaks a rule in
[the writing style](writing-style.md) that a program can check.

## Start here

Read these five pages in order the first time.

| | Page | What it covers |
|---|---|---|
| 1 | [Product overview](product-overview.md) | What Umbra is, who it is for, and how it compares with other coding agents |
| 2 | [Glossary](glossary.md) | Each term the pages use, explained in one or two sentences |
| 3 | [Getting started](getting-started.md) | Installing, choosing a model, a first task, and checking what Umbra found |
| 4 | [How it works](how-it-works.md) | The loop, the tools the model is given, and how a turn ends |
| 5 | [Common questions and troubleshooting](troubleshooting.md) | Short answers to the questions people ask first, and what to do when something fails |

## Running a task

What you see and do while Umbra works.

| | Page | What it covers |
|---|---|---|
| 6 | [The terminal view](terminal.md) | The header, the input line, the status bar, the pickers, every key, and what Umbra prints through a pipe |
| 7 | [Slash commands](slash-commands.md) | Every command that starts with `/`, and how to write your own |
| 8 | [How replies are drawn](rendering.md) | Markdown, footnotes, math, Mermaid diagrams and syntax colors in the transcript |
| 9 | [Modes](modes.md) | Confirm, yolo and human mode, refusing a command, commands that run without asking, and the limits |
| 10 | [Plan mode](plan-mode.md) | Writing a plan before any file changes, approving it, what Umbra refuses while it plans, and what it costs |
| 11 | [Sub agents](sub-agents.md) | The `task` tool: a sub task in a separate conversation that returns only its report, what it starts with, the result, and the settings |
| 12 | [Where commands run](environment.md) | The local shell, Docker, the workspace guard, timeouts and the change summary |
| 13 | [Ctrl+C and steering](interrupting.md) | Stopping a run, and telling the model to do something else while it works |
| 14 | [Sessions](sessions.md) | Saving, resuming, copying and exporting a session, and where sessions are kept |
| 15 | [Images](images.md) | Sending an image with a task, and which models accept one |
| 16 | [Long sessions and compaction](compaction.md) | What Umbra does when the conversation no longer fits the model, and how to change it |
| 17 | [Memory](memory.md) | What Umbra remembers between sessions, `/remember` and `/forget`, and how to turn memory off |

## Models and cost

| | Page | What it covers |
|---|---|---|
| 18 | [Models and credentials](providers.md) | Claude and every other provider, adding an API key, provider settings, retries and the prompt cache |
| 19 | [Local models](local-models.md) | Running Umbra against llama.cpp or another server on your machine |
| 20 | [Thinking effort](effort.md) | `/effort`, `--effort`, and what each level sends to each provider |
| 21 | [Cost and usage](cost.md) | The prices Umbra uses, what the status bar shows, and the cost of one task worked out |

## Your own files

The files Umbra reads to learn about you and your project, and the ones Umbra writes.

| | Page | What it covers |
|---|---|---|
| 22 | [Where files are found](discovery.md) | Every place Umbra looks for instruction files, skills, command files and MCP servers, in order |
| 23 | [Skills](skills.md) | Writing a skill, where the skill goes, and how the model uses it |
| 24 | [MCP](mcp.md) | Adding a server, the MCP panel, the formats Umbra reads, and the limits |
| 25 | [Hooks](hooks.md) | Commands Umbra runs before and after tool calls and at other points in a session |
| 26 | [Files Umbra keeps](files.md) | Every file and folder Umbra reads or writes in your home folder and in a project |

## Settings, the command line and editors

| | Page | What it covers |
|---|---|---|
| 27 | [Configuration](configuration.md) | Every setting with its default, a complete example, and the three ways to change a setting |
| 28 | [Prompt templates](templates.md) | The text Umbra sends the model, and how to replace it |
| 29 | [Command line](command-line.md) | Every command and option, the environment variables, updating, and the exit codes |
| 30 | [Editors and ACP](acp.md) | Running Umbra in Zed, a JetBrains IDE or Unluminous |
| 31 | [Usage statistics and privacy](privacy.md) | Every event that is sent, what is never sent, and how to turn the statistics off |

## Measurements

| | Page | What it covers |
|---|---|---|
| 32 | [Feature comparison](feature-comparison.md) | Umbra against mini-swe-agent, Claude Code, Codex CLI and opencode, feature by feature, and why some features are left out |
| 33 | [Eval status](../evals/STATUS.md) | Umbra against pi on 61 graded tasks: the metrics where Umbra is ahead and the ones where it is not yet |

## Working on it

For a person or an agent who changes this repository.

| | Page | What it covers |
|---|---|---|
| 34 | [Architecture](architecture.md) | The layers, one run from start to finish, and which files hold each feature |
| 35 | [Repository and building](repository.md) | What is where, building, what each set of tests checks, and the evals |
| 36 | [Releasing](releasing.md) | How a tag becomes a GitHub release, a Homebrew formula and an ACP registry entry |
| 37 | [Writing style](writing-style.md) | How to write and check a page in this folder or a chapter on umbra.ing |
| | [`AGENTS.md`](../AGENTS.md) | The starting page for an AI agent that changes this repository |

## Design documents

The design documents under [`tasks/`](../tasks) record why each larger part of Umbra was built the
way it was. They describe the plan at the time it was written. These pages describe what Umbra does
now.

| Document | What it designed |
|---|---|
| [`umbra-harness-tdd.md`](../tasks/umbra-harness-tdd.md) | The harness, the loop and the discovery of other tools' files |
| [`umbra-compaction-tdd.md`](../tasks/umbra-compaction-tdd.md) | The mask and summary passes |
| [`umbra-images-resume-interrupt-tdd.md`](../tasks/umbra-images-resume-interrupt-tdd.md) | Images, sessions and Ctrl+C |
| [`umbra-acp-distribution-tdd.md`](../tasks/umbra-acp-distribution-tdd.md) | ACP, the releases and the install scripts |
| [`umbra-conversational-turns-and-fullscreen-tdd.md`](../tasks/umbra-conversational-turns-and-fullscreen-tdd.md) | Reply turns and the first fullscreen view |
| [`umbra-improvements-v2-tdd.md`](../tasks/umbra-improvements-v2-tdd.md) | The structured terminal view |
| [`umbra-fixes-part-5-tdd.md`](../tasks/umbra-fixes-part-5-tdd.md) | The status bar under the input, syntax colors, `umbra config` and `umbra session`, and updates |
| [`umbra-issues-v34-tdd.md`](../tasks/umbra-issues-v34-tdd.md) | Writing only the changed rows, Mermaid diagrams, math, footnotes, and `umbra resume` with no model configured |
| [`umbra-memory-tdd.md`](../tasks/umbra-memory-tdd.md) | Memory between sessions, and the evals that judge it |
| [`umbra-hooks-tdd.md`](../tasks/umbra-hooks-tdd.md) | Hooks, and the evals that judge them |
| [`umbra-effort-tdd.md`](../tasks/umbra-effort-tdd.md) | The `/effort` command and completion of command arguments |
| [`umbra-plan-mode-tdd.md`](../tasks/umbra-plan-mode-tdd.md) | Whether a plan mode would help, measured |
| [`umbra-sub-agents-tdd.md`](../tasks/umbra-sub-agents-tdd.md) | Sub agents, and the evals that judge them |
| [`umbra-hillclimb-tdd.md`](../tasks/umbra-hillclimb-tdd.md) | The first experiments that improve Umbra against pi |
| [`umbra-hillclimb-3-tdd.md`](../tasks/umbra-hillclimb-3-tdd.md) | The third round of experiments against pi |
| [`umbra-hillclimb-4-tdd.md`](../tasks/umbra-hillclimb-4-tdd.md) | The fourth round: reasoning tokens and precise edits |
| [`umbra-vs-claude-code-haiku-tdd.md`](../tasks/umbra-vs-claude-code-haiku-tdd.md) | Running the evals with Umbra and Claude Code on the same Claude model |
| [`umbra-vs-claude-code-hillclimb-tdd.md`](../tasks/umbra-vs-claude-code-hillclimb-tdd.md) | The experiments that improve Umbra against Claude Code |

Three folders hold the research behind a design:
[`umbra-hooks-research/`](../tasks/umbra-hooks-research),
[`umbra-plan-mode-research/`](../tasks/umbra-plan-mode-research) and
[`umbra-sub-agents-research/`](../tasks/umbra-sub-agents-research).

## Data files

Two files in this folder are data read by tests.

| File | What it holds |
|---|---|
| [`style-rules.txt`](style-rules.txt) | The phrases a page may not use. `tests/documentation.rs` reads it |
| [`telemetry-contract-v2.json`](telemetry-contract-v2.json) | The events and values the usage statistics may send. `tests/telemetry.rs` checks every request against it |
