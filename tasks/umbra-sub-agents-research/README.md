# Research behind the sub agents design (task-3420)

These are the reports that `tasks/umbra-sub-agents-tdd.md` was written from. They were made on 2026-12-13. Each report was written by a research agent that read the sources named in it, and each statement in a report has a label that says where it came from: source code at a named commit, official documentation, a claim by a third party, or the agent's own inference.

| File | What it holds |
|---|---|
| `claude-code.md` | Claude Code and the Claude Agent SDK: the `Agent` tool, the `fork` type, agent files, limits, the prompts, the reported problems |
| `opencode.md` | opencode: the v1 `task` tool and the v2 `subagent` tool, from source |
| `hermes-agent.md` | Hermes Agent from Nous Research: `delegate_task`, the result format, and its own review of a run with 1,393 children |
| `codex-cli.md` | OpenAI Codex CLI: `spawn_agent` v1 and v2, how the copied history is built, roles |
| `other-harnesses.md` | pi and its author's position, Gemini CLI, Qwen Code, Cursor, Amp, Roo Code, Cline, Goose, Crush, OpenHands, Copilot, Cognition |
| `frameworks.md` | Deep Agents, the OpenAI Agents SDK, the Claude Agent SDK, Google ADK, LangGraph and eleven more, with the ways each passes context to a child and results to a parent |
| `measurements.md` | The published measurements of when delegation helps, when it hurts and what it costs, each with its source and how strong it is |
| `prompt-cache-mechanics.md` | What the prompt cache of llama.cpp, Ollama, vLLM, Anthropic, OpenAI and others does when two conversations take turns |
| `umbra-agent-loop.md` | A map of `src/services/agent_service.rs` and the services it calls, at commit f285690 |
| `umbra-around-the-loop.md` | A map of the providers, the prompt templates, sessions on disk, events and the three front ends, hooks, discovery, memory, settings and tests, at commit f285690 |
| `umbra-evals.md` | How the eval suite works and how memory, hooks and plan mode were measured |

## How far to trust them

- Line numbers in the three Umbra maps are from commit f285690. Check them against the code before using one.
- Web pages were read through a fetch tool that returns a summary written by a small model. A quotation from a web page may differ slightly from the page. Quotations from source code were read from a clone and are exact.
- Prices and limits of the Anthropic and OpenAI APIs change. Read the provider's page again before relying on a number.
- Paths that begin with `<clones>` or `<scratch>` were folders on the machine that did the research. They no longer exist.
