# Feature comparison

This page compares what Umbra 1.3.0 does with four other coding agents, feature by feature. The
comparison is dated December 6, 2026. The Umbra column is what release 1.3.0 does, checked against
the source code on that date. The columns for mini-swe-agent, Claude Code, Codex CLI and opencode
come from each project's own documentation as of November 2026, and were not checked again on
December 6. The last column, pi 1.3.0, holds only what the suite in `evals/` measured, and says
`not measured` for every other row. [The eval status](../evals/STATUS.md) says how each measurement
is made and has the current numbers.

| Feature | Umbra | mini-swe-agent | Claude Code | Codex CLI | opencode | pi 1.3.0 |
|---|---|---|---|---|---|---|
| Native tool calling | yes | yes | yes | yes | yes | not measured |
| Text actions for models without tool calling | yes (`--text`) | yes | no | no | no | not measured |
| The shell keeps its folder and variables between commands | yes, by default (`environment.persistent_shell`) | no | yes | yes | yes | not measured |
| Dedicated file read and edit tools | an `edit` tool (`edit_tool`); files are read with bash | no | yes | yes | yes | not measured |
| Run commands in Docker | yes (`--docker`) | yes | sandboxing | sandboxing | no | not measured |
| Confirm before each command | yes | yes | yes | yes | yes | not measured |
| Human mode (you type the commands) | yes | yes | no | no | no | not measured |
| Step, cost and time limits | yes | yes | turn limit | not documented | not documented | not measured |
| Time limit for one command | yes, 120 seconds, and the model can ask for up to 600 | not documented here | not documented here | not documented here | not documented here | no limit on a command: one reference run was lost to a hung `find /` (ledger E9) |
| Cost tracking | yes | yes | yes | yes | yes | not measured |
| Saved record of every run | yes, a journal, and a trajectory JSON in mini-swe-agent format from `umbra export` or `-o` | yes | transcripts | session logs | yes | not measured |
| Reads mini-swe-agent YAML configs | yes | yes | no | no | no | not measured |
| Anthropic models | yes | yes, through LiteLLM | yes | no | yes | not measured |
| OpenAI compatible servers (llama.cpp, Ollama, vLLM) | yes | yes, through LiteLLM | no | yes | yes | not measured |
| Prompt caching | yes, with cache breakpoints on the anthropic provider. See [Models and credentials](providers.md) | yes | yes | yes | yes | cache hit rate 82.4% in the 61 task run |
| Retries with backoff | yes | yes | yes | yes | yes | not measured |
| CLAUDE.md, AGENTS.md, GEMINI.md and rule files | yes, all of them | no | CLAUDE.md, AGENTS.md | AGENTS.md | AGENTS.md, CLAUDE.md | not measured |
| `@path` imports in instruction files | yes | no | yes | no | no | not measured |
| Agent Skills (SKILL.md) | yes, from every tool's folders | no | yes | yes | yes | not measured |
| Custom slash commands | yes, from every tool's folders | no | yes | yes | yes | not measured |
| MCP over stdio | yes | no | yes | yes | yes | not measured |
| MCP over HTTP and SSE | yes | no | yes | yes | yes | not measured |
| MCP 2026-07-28 (no handshake) | yes | no | not documented | not documented | optional | not measured |
| MCP config from other tools' files | yes | no | no | no | no | not measured |
| MCP OAuth sign in | no | no | yes | yes | yes | not measured |
| Rules that apply only to some file paths | no, only rules for every file | no | yes | no | no | not measured |
| Context compaction | yes: mask old outputs, then summarize. See [Long sessions and compaction](compaction.md) | no | yes | yes | yes | compaction tasks passed in 44.4% of runs |
| Subagents | no | no | yes | yes | yes | not measured |
| Hooks | yes, nine events, with approval for project hooks and persistent hooks. See [Hooks](hooks.md) | no | yes | yes | yes | through an extension; 49 of 52 conformance scenarios, see below |
| Plan mode | yes (`--plan`, `/plan`, the ACP plan mode), with a write guard and an approval step | no | yes | not documented | yes | not measured |
| Todo list tool | no | no | yes | yes | yes | measured and removed, see below |
| Web fetch and web search | no | no | yes | yes | yes | not measured |
| Image input | yes (`-i`, typed paths, MCP images) | optional | yes | yes | yes | not measured |
| Paste an image from the clipboard | no. Umbra never reads the clipboard, and an image file path you paste or type is attached | no | yes | yes | yes | not measured |
| Resume a past session | yes (`--resume`, `--continue`, `--fork`, `--at`) | no | yes | yes | yes | session tasks passed in 95.2% of runs |
| Ctrl+C stops the current step and asks for a comment | yes | yes | yes, with Esc | yes, with Esc | yes, with Esc | not measured |
| Full screen terminal interface | yes | no | yes | yes | yes | not measured |
| Agent Client Protocol, for editors | yes (`umbra acp`) | no | through an adapter | through an adapter | yes | not measured |
| Git checkpoints and undo | no | no | yes | not documented | yes | not measured |

## Why some features are left out

The rows marked "no" for Umbra are left out on purpose, to keep the loop as small and as easy to
follow as mini-swe-agent's. An MCP server can supply several of them, such as web search or a
browser.

| Left out | What to use instead |
|---|---|
| A dedicated file read tool | The model reads with `cat` and `sed -n`. Each read is a command you can read and run again |
| Subagents | Run a second Umbra in another terminal, or have the agent run `umbra -q -t "<task>" --exit-immediately` as a command |
| A todo list tool | A plan from plan mode. A `plan` tool that kept a step list was measured on Claude Haiku 5.5, 24 planning tasks at 10 reps, and passed 85.4% against 90.4% without it (95% interval of the difference -10.0 to -0.4), with no gain on the long tasks with ordered steps (62.5% against 75.0%). It was removed |
| Checklist reminders that send the approved plan again during the work | The approved plan stays in the conversation, and is sent again after a compaction. With the plan written as a checklist and sent again every 8 requests, Claude Haiku 5.5 passed 82.9% of 24 planning tasks at 10 reps against 85.0% for plan mode without it. On the local model, plan mode without reminders lost 5.0 points on the long tasks with ordered steps, less than the 50 points those tasks vary between two sets of runs, so the reminders had no loss to make up. It was removed |
| Web fetch and web search | An MCP server that offers them |
| Rules that apply only to some file paths | Umbra reads the rule files that apply to every file. See [Where files are found](discovery.md#rules-for-instruction-files) |
| MCP OAuth sign in | A server that takes a token in a header, such as `headers = { Authorization = "Bearer ${TOKEN}" }` |
| An approval that clears the conversation and keeps only the request and the plan | `/plan approve` carries out the plan in the same conversation. On Claude Haiku 5.5, 24 planning tasks at 3 reps, the clearing approval passed 79.2% against 88.9% for the approval that keeps the conversation, and 90.4% with no plan. With the conversation cleared, the plan outweighed a short reply that changed it |

## Hooks measured against Claude Code and pi

The numbers in this section and the next come from the eval suite. [The eval status](../evals/STATUS.md)
and [the eval README](../evals/README.md) say how the suite runs and how a result is judged.

`node evals/run.mjs conformance` runs 52 hook scenarios on each agent with a scripted model, so
every agent gets the same replies. pi has no command hooks, so its column comes from an extension
written for the benchmark that follows the same rules. Umbra passes all 52 on Windows, Linux and
macOS.

| | Umbra | Claude Code 2.1.335 | pi 1.3.0 with the benchmark's extension |
|---|---|---|---|
| Conformance scenarios passed, of 52 | 52 | 45 | 49 |
| Of those, the four that test project hook approval | 2 of 2 | 0 of 2 | 1 of 2 |

Claude Code fails three scenarios in which a hook prints text that is not valid, because it shows
nothing about them. It passes the scenario with two hooks that both rewrite a call in 2 of 5 runs,
because it runs matching hooks at the same time. It runs project hooks in print mode without
asking. pi runs a changed hook definition without asking again, because it trusts a whole folder.
In Umbra a `post_tool_use` hook set on the `edit` tool also runs after a command that wrote a
matching file. Claude Code and pi run it only after their own edit tools, so they fail that
scenario, and pi runs two matching hooks with the same program twice.

`node evals/run.mjs hookbench` times a session of 50 commands on Windows, with release builds and
the median of 5 runs.

| | Umbra | Claude Code 2.1.335 | pi 1.3.0 |
|---|---|---|---|
| Time per command with no hooks | 42.2 ms | 84.0 ms | 49.1 ms |
| Time a native hook program adds each time it runs | 5.3 ms | 50.1 ms | 7.4 ms |
| Time a Node hook program adds each time it runs | 39.2 ms | 85.8 ms | 42.6 ms |
| Time a persistent hook adds each time it runs | 0.9 ms | no persistent hooks | no persistent hooks |
| Hook processes started when no hook matches | 0 | 0 | 0 |

The Umbra build before hooks took 42.6 ms per command, so a session with no hooks costs the same.

The `hooks` category of the eval suite has 24 tasks whose hidden checks need what the project's
hooks do: a check after an edit, tests before the turn ends, a guard that names the allowed way,
facts for the task, a rewritten command and a formatter. Each agent gets the same hooks.

| Model | Agent | Pass rate | Mean score | Verdict on pass rate |
|---|---|---|---|---|
| Local Qwen model | Umbra with hooks, two runs of 5 reps | 93.8% (225 of 240) | 98.6% | tie, Umbra ahead |
| Local Qwen model | pi 1.3.0 with the benchmark's extension, 5 reps | 81.7% (98 of 120) | 90.4% | |
| Local Qwen model | Umbra without hooks, 5 reps | 54.2% (65 of 120) | 73.3% | |
| Haiku 5.5 | Umbra with hooks, two runs of 5 reps | 95.4% (229 of 240) | 98.9% | tie, Umbra ahead |
| Haiku 5.5 | Claude Code with the same hooks, one run each on 2.1.335 and 2.1.336, 5 reps | 93.8% (225 of 240) | 98.4% | |

A difference on pass rate counts only when it is larger than the spread of the other agent's own
runs, which is 12.5 points for pi and 12.5 points for Claude Code here, so both rows read as a tie
with Umbra ahead. On mean score, the share of hidden checks passed, the verdict against pi is
Umbra. The cells Umbra fails with hooks are wrong work that no hook in the tier checks, such as an
order total added wrong.

## How Umbra measures against another agent

The eval suite in `evals/` gives Umbra and pi the same 61 tasks on the same local model and grades
each result with a hidden verifier. [The eval status](../evals/STATUS.md) has the current numbers,
the metrics where Umbra is ahead and the ones where it is not yet, and [the ledger](../evals/LEDGER.md)
records every experiment.
