# Thinking effort

This page explains how to set how much a model thinks before it answers, and what Umbra sends to
each provider for each level. Effort is one setting for every model maker. Umbra writes it in the
field that each maker reads.

## An example

Start a task with a high effort level:

```bash
umbra --effort high "find why the tests fail"
```

The header shows the model and the level that is sent, as `model · effort high`. Type `/effort` in
the terminal to see the levels the model takes and what each one sends. The fullscreen view opens
a picker, and the inline view prints a list. This is the list for `gpt-5.1`, followed by a level
that model does not take, a word that is not a level, and two levels that were accepted:

```text
❯   · effort high. gpt-5.1 takes:
      default  send nothing; the provider's own settings apply
      none     reasoning_effort = none (the model's default)
      low      reasoning_effort = low
      medium   reasoning_effort = medium
      high     reasoning_effort = high
    Type /effort <level>.

▲ gpt-5.1 does not take effort xhigh. It takes none, low, medium, high

▲ unknown effort 'turbo'. Use none, minimal, low, medium, high, xhigh, max or default

❯   · effort none from the next model call (reasoning_effort = none)

❯   · effort default from the next model call: the provider's own settings apply
```

A change made with `/effort` applies from the next model call and lasts for the session. It does not
change the config file.

## How to set the effort

| Where | How | Lasts for |
|---|---|---|
| The config file | `effort = "high"`, or `umbra config set effort high` | Every session |
| The command line | `umbra --effort high "task"` | That run. It overrides the config file |
| A session | `/effort` opens a picker. `/effort high` sets a level. `/effort default` clears it | That session. The config file is unchanged |
| A running session from a command | `umbra session effort high`. The agent can run it too | The session it names |
| One provider | `effort = "high"` under `[providers.<name>]`. Anthropic only | Every session that uses the provider |

The top level `effort` setting, `--effort` and `/effort` override the `effort` of a provider.
`umbra --effort turbo` stops before any request is sent:

```text
$ umbra --effort turbo "x"
umbra: unknown effort 'turbo'. Use none, minimal, low, medium, high, xhigh, max or default
```

## The levels

The levels are `none`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`, from the least thinking
to the most. Each model maker names its own levels and takes some of these words. The word `default`
clears the setting, and Umbra then sends no effort at all, so the provider's own settings apply.

## What each provider is sent

Umbra looks the model up in this table. Each row is a family of models, and the model id is matched
from its start. The levels are the ones the model takes. A model's own default is the level the
maker's API uses when the request has no effort.

| Models | Field sent | Levels the model takes | The model's own default |
|---|---|---|---|
| Claude Fable, Mythos, Opus and Sonnet 5.x, Haiku 5.5, Opus 4.7 and 4.8 | `output_config.effort` | low, medium, high, xhigh, max | high. It is medium for Opus 5.5 and Haiku 5.5 |
| Claude Opus 4.6 and Sonnet 4.6 | `output_config.effort` | low, medium, high, max | high |
| Claude Opus 4.5 | `output_config.effort` | low, medium, high | high |
| Claude Opus 4.0 to 4.2, Sonnet 4.0, 4.2 and 4.5, every Haiku before 5.5, and Claude 3 | nothing | No level | |
| GPT-6 Astra and Sol | `reasoning_effort` | low, medium, high, xhigh, max | medium |
| Other GPT-6 models | `reasoning_effort` | none, low, medium, high, xhigh, max | medium |
| GPT-5.5 and GPT-5.6 | `reasoning_effort` | low, medium, high, xhigh, max | medium |
| GPT-5.2, 5.3 and 5.4 | `reasoning_effort` | none, low, medium, high, xhigh | none |
| GPT-5.1 | `reasoning_effort` | none, low, medium, high | none |
| GPT-5 | `reasoning_effort` | minimal, low, medium, high | medium |
| o1, o3, o4, and OpenAI's open weight models | `reasoning_effort` | low, medium, high | medium |
| GPT-4 and GPT-3 | nothing | No level | |
| GLM 5.3 and later | `reasoning_effort` | low, high, max | max |
| GLM 5.2 | `reasoning_effort` | none, minimal, low, medium, high, xhigh, max | max |
| Earlier GLM models | `thinking.type`, `disabled` or `enabled` | none, high | high |
| DeepSeek | `reasoning_effort`, and `thinking.type = disabled` for none | none, low, high, max | high |
| Kimi K3 | `reasoning_effort` | low, high, max | max |
| Kimi K2 | `thinking.type`, `disabled` or `enabled` | none, high | high |
| Gemini 2.5 | `reasoning_effort` | none, low, medium, high | |
| Gemini 3 and later | `reasoning_effort` | low, medium, high | |
| Qwen on Alibaba Model Studio | `enable_thinking` and `thinking_budget` | none, low, medium, high | high |
| Any model through OpenRouter | `reasoning.effort` | The levels of the model's row above, or all seven for a model that is not in the table or takes no level | |

A model on a server on your machine is a separate case. See
[A server on this machine](#a-server-on-this-machine).

Claude models before Opus 4.5 take no level, and neither do Sonnet 4.5 and Haiku 4.5. Umbra sends
nothing for them, and `/effort` says that the model takes no effort level. The GPT-4 models take no
level either.

A request to Claude through the `anthropic` provider with `--effort high` has these fields. The
system text, the messages and the tools are left out:

```json
{
  "model": "claude-haiku-5-5",
  "max_tokens": 128000,
  "stream": true,
  "output_config": { "effort": "high" }
}
```

## A server on this machine

A server on this machine is one whose `base_url` contains `localhost`, `127.0.0.1`, `[::1]` or
`0.0.0.0`. A model that is in the table above keeps its own row when that row is not a Qwen, a GLM
before 5.2 or a Kimi K2 row. For example, `gpt-oss` on Ollama takes `reasoning_effort`. Qwen, GLM
before 5.2, Kimi K2, and any model that is not in the table, take the levels `none`, `low`, `medium`
and `high` on a server on this machine. Umbra turns the level into thinking on or off and a
reasoning budget:

| Level | Thinking | Reasoning budget |
|---|---|---|
| none | off | none |
| low | on | 2,000 tokens |
| medium | on | 8,000 tokens |
| high | on | none |

The same table is used for Qwen on Alibaba Model Studio, where Umbra sends `enable_thinking` and, for
`low` and `medium`, `thinking_budget`.

On a server on this machine, the level replaces the provider's `reasoning_budget` for the session and
clears `reasoning_budget_after_change`. A level of `high` removes the budget, even when
`reasoning_budget` is set in the config. For a Qwen model on a llama.cpp server, these are the
request fields for each level. The config in this run had `reasoning_budget = 8000`:

```text
--effort default   {"chat_template_kwargs":{"preserve_thinking":true},...,"thinking_budget":8000}
--effort none      {"chat_template_kwargs":{"enable_thinking":false,"preserve_thinking":true},...}
--effort low       {"chat_template_kwargs":{"enable_thinking":true,"preserve_thinking":true},...,"thinking_budget":2000}
--effort medium    {"chat_template_kwargs":{"enable_thinking":true,"preserve_thinking":true},...,"thinking_budget":8000}
--effort high      {"chat_template_kwargs":{"enable_thinking":true,"preserve_thinking":true},...}
```

The dots stand for `max_tokens`, `model`, `stream` and `stream_options`, which are the same in every
request. The reasoning budget is explained in [Local models](local-models.md#a-reasoning-budget-for-one-reply).

## A level the model does not take

`--effort` and the `effort` setting accept any of the seven levels, and Umbra sends the nearest level
the model takes.

- A level the model does not take is sent as the highest level the model takes below it. `xhigh` is
  `high` on GPT-5.1.
- A level that asks for some thinking is never sent as `none`. `low` on a model that only turns
  thinking on or off turns it on.
- A level below the lowest level the model takes is sent as the lowest level. `none` on GPT-6 Sol is
  `low`.

`/effort` is stricter. For a model that Umbra knows, it refuses a level the model does not take and
lists the levels it does, as in the example at the top of this page.

After `/model` switches to a model that takes a different set of levels, a notice says which level
is sent:

```text
❯   · effort xhigh is high for llama/gpt-5.1

❯   · llama/gpt-4o takes no effort level, so effort xhigh is not sent
```

## A model that Umbra does not know

A model that is not in the table gets a guess. Umbra uses `low`, `medium`, `high`, `xhigh` and `max`
as `output_config.effort` for an `anthropic` provider. For any other OpenAI compatible server it
uses `low`, `medium` and `high` as `reasoning_effort`. On a server on this machine it uses the
thinking levels in the table above. When the levels are a guess, `/effort` says so and takes any
of the seven.

## Requests that ignore the effort level

The session title and the memory notes are asked for without the effort level, so a high level set
for the work does not make these short requests think longer.

## Related pages

- [Models and credentials](providers.md) explains providers and the `effort` setting of a provider.
- [The terminal view](terminal.md) shows the effort in the header.
- [Command line](command-line.md) lists `--effort` and `umbra session effort`.
