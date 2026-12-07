# Umbra: the `/effort` command and completion for command arguments (task-3249)

## The ask

> Add a /effort command that allows users to set the effort level. Provide options known for the
> model (research online lists of popular models like Claude, Codex, GLM, qwen, etc.). We also
> want auto complete for our commands.

## What Umbra does today

- Effort exists only as provider settings in the config file. `providers.<name>.effort` is sent as
  `output_config.effort` and only the `anthropic` kind reads it. For an OpenAI compatible server
  the nearest settings are `thinking` (`chat_template_kwargs.enable_thinking`) and
  `reasoning_budget`. Nothing sends `reasoning_effort`.
- The only way to change effort inside a session is `/config`, which writes a config file, so the
  change also reaches every later session.
- The fullscreen view's command popup completes command names. It closes once a space is typed,
  so nothing completes an argument such as `/mode yolo` or `/model local/qwen`.

## What each model family accepts

Read from each maker's documentation on 2026-12-05.

| Family | How effort is sent | Levels | Default |
|---|---|---|---|
| Claude, Anthropic API | `output_config.effort` | Fable 5.x, Mythos 5.x, Opus 5.x, Sonnet 5.x, Haiku 5.5, Opus 4.7 and 4.8: low, medium, high, xhigh, max. Opus 4.6 and Sonnet 4.6: low, medium, high, max. Opus 4.5: low, medium, high | high; Opus 5.5 and Haiku 5.5: medium |
| OpenAI GPT-6 Astra and Sol | `reasoning_effort` | low, medium, high, xhigh, max | medium |
| OpenAI GPT-6 Terra, Luna, other GPT-6 | `reasoning_effort` | none, low, medium, high, xhigh, max | medium |
| OpenAI GPT-5.6, GPT-5.5 | `reasoning_effort` | low, medium, high, xhigh, max (from Codex's own model list) | medium |
| OpenAI GPT-5.2 | `reasoning_effort` | none, low, medium, high, xhigh | none |
| OpenAI GPT-5.1 | `reasoning_effort` | none, low, medium, high | none |
| OpenAI GPT-5 | `reasoning_effort` | minimal, low, medium, high | medium |
| OpenAI o1, o3, o4 | `reasoning_effort` | low, medium, high | medium |
| gpt-oss | `reasoning_effort` | low, medium, high | medium |
| GLM 5.3, 5.4 | `reasoning_effort` | low, high, max | max |
| GLM 5.2 | `reasoning_effort` | none, minimal, low, medium, high, xhigh, max | max |
| GLM 4.5 to 5.1 | `thinking.type` enabled or disabled | none, high (thinking off, on) | high |
| DeepSeek | `reasoning_effort`; none is `thinking.type = disabled` | none, low, high, max | high |
| Kimi K3 | `reasoning_effort` | low, high, max | max |
| Kimi K2 | `thinking.type` enabled or disabled | none, high | high |
| Gemini 2.5 | `reasoning_effort` | none, low, medium, high | model default |
| Gemini 3 and later | `reasoning_effort` | low, medium, high | model default |
| Qwen 3 on a server on this machine (llama.cpp, NInfer, Ollama, vLLM) | `chat_template_kwargs.enable_thinking` and the reasoning budget Umbra already sends | none, low, medium, high | high |
| Qwen 3 on Alibaba Model Studio | top level `enable_thinking` and `thinking_budget` | none, low, medium, high | high |
| Any model through OpenRouter | `reasoning.effort` | the family's levels when Umbra knows it, otherwise none, minimal, low, medium, high, xhigh, max | |

Sources: the Claude effort page (platform.claude.com/docs/en/build-with-claude/effort), the OpenAI
reasoning guide and model pages (developers.openai.com/api/docs), Z.ai thinking mode and chat
completion reference (docs.z.ai), DeepSeek thinking mode (api-docs.deepseek.com), Kimi thinking
models (platform.kimi.ai/docs), Google's OpenAI compatibility page (ai.google.dev), Alibaba Model
Studio deep thinking (alibabacloud.com/help/en/model-studio/deep-thinking), OpenRouter reasoning
tokens (openrouter.ai/docs), Ollama thinking (docs.ollama.com).

### The levels for Qwen on this machine

Qwen 3 has no effort levels, only thinking on or off and a token budget. Umbra maps the words:

| Level | thinking | reasoning budget |
|---|---|---|
| none | off | none |
| low | on | 2,000 tokens |
| medium | on | 8,000 tokens |
| high | on | none |

The budgets stay below the 16,000 token reply limit Umbra sends to a server on this machine, which
`check_reasoning_budget` requires. Both numbers are starting points and not measured results; the
reasoning budget work in task-2766 measured 8,000 as a useful cap on the local Qwen.

## Design

### 1. The catalog: `src/models/effort.rs`

A pure table, no I/O.

```rust
pub const LEVELS: &[&str] = &["none", "minimal", "low", "medium", "high", "xhigh", "max"];

pub enum EffortWire { OutputConfig, ReasoningEffort, ReasoningOrThinkingOff, ThinkingSwitch,
                      LocalThinking, QwenCloud, OpenRouter, Ignored }

pub struct EffortProfile { pub family: &'static str, pub levels: &'static [&'static str],
                           pub default: Option<&'static str>, pub wire: EffortWire, pub known: bool }

pub fn profile(kind: &str, base_url: &str, model: &str) -> EffortProfile;
pub fn fit(profile: &EffortProfile, wanted: &str) -> Option<&'static str>;
pub fn rank(level: &str) -> Option<usize>;
```

- `profile` strips a vendor prefix (`openai/gpt-5` on OpenRouter), lowercases the id and matches the
  families in the table in order. A model it does not know gets a guessed profile with
  `known = false`: low to max for the `anthropic` kind, none to high with `LocalThinking` for a
  server on this machine, every level through OpenRouter, and low, medium, high as
  `reasoning_effort` for any other OpenAI compatible server.
- `fit` returns the level to send: the level itself when the model takes it, otherwise the highest
  level the model takes below it, otherwise the model's lowest level. `xhigh` on GPT-5.1 becomes
  `high`. `default` (or an empty value) returns None, which sends nothing.

### 2. Sending it: `src/services/providers/effort.rs`

`apply(config: &mut ProviderConfig, profile, level)` writes the level into a copy of the provider
settings, for one provider instance:

| Wire | What it sets |
|---|---|
| OutputConfig | `effort` |
| ReasoningEffort | `extra_body.reasoning_effort` |
| ReasoningOrThinkingOff | `extra_body.thinking = {"type": "disabled"}` for none, otherwise `extra_body.reasoning_effort` |
| ThinkingSwitch | `extra_body.thinking.type` disabled for none, enabled otherwise |
| LocalThinking | `thinking` off for none, on otherwise; `reasoning_budget` 2,000, 8,000 or unset |
| QwenCloud | `extra_body.enable_thinking`, `extra_body.thinking_budget` |
| OpenRouter | `extra_body.reasoning = {"effort": level}` |
| Ignored | nothing (the replay provider) |

`create_provider` calls it when `config.effort` is set, before `check_reasoning_budget`, so a
level that would make an invalid request is refused when the provider is built.

### 3. The setting and the flag

- `effort` in `UmbraConfig`, a top level string, empty by default, which means the provider's own
  settings apply. It overrides `providers.<name>.effort` and the thinking settings for the model in
  use. It is in the settings schema in the Model section and applies from the next model call; a
  change in `/config` rebuilds the provider.
- `--effort <LEVEL>` on every command that runs a session, like `-m`.

### 4. `/effort`

| Typed | Fullscreen view | Inline |
|---|---|---|
| `/effort` | a picker: `default`, then the model's levels with what each sends; the current one marked | a notice listing the levels and the current one |
| `/effort high` | from the next model call; notice `effort high from the next model call` | same |
| `/effort default` | clears the session's level | same |
| `/effort turbo` | refused: `unknown effort 'turbo'. claude-opus-5-5 takes low, medium, high, xhigh, max` | same |
| `/effort xhigh` on GPT-5.1 | refused with the levels the model takes, because it is a known model | same |

The level lives in the session's config (`parts.config.effort`) and is not written to a file.
Switching model keeps the requested level; when the new model does not take it, the provider sends
the fitted level and a notice says so (`effort xhigh is high for gpt-5.1`). The header's model row
ends with ` · effort <level>` when a level is set.

`umbra session effort <level>` sends the same command to a running session through the control
folder, and `umbra session status` prints the effort. ACP offers an `effort` config option beside
`mode` and `model`, with the model's levels and `default`.

### 5. Completion for command arguments

The popup now also opens after `/<command> ` for the commands whose arguments can be listed:

| Command | Choices |
|---|---|
| `/effort` | `default` and the levels of the model in use, with what each sends |
| `/model` | the named models, the listed models, and the known models of the providers with a credential (`offered_models`) |
| `/mode` | confirm, yolo, human, refuse |
| `/resume` | this folder's saved sessions, newest first, with their titles |

`command_service::popup(text, commands, arguments)` returns the prefix to keep and the matches, so
the same function serves command names and arguments. Tab or a click completes, and Enter runs a
line whose argument matches a choice exactly, as for command names. Matching is by prefix then by
substring, ignoring case.

The inline view reads whole lines from a cooked terminal, so it gets no popup. `/effort` with no
level prints the choices there.

## Decisions made while building

- **A level that asks for some thinking is never fitted down to `none`.** `low` on GLM 4.6, which
  only switches thinking on or off, turns thinking on. Fitting it to `none` would turn thinking off for
  a request that asked for some.
- **The session title and the memory notes are asked for without the effort level**
  (`Agent::side_provider`), the way they already go without the reasoning budget. Compaction summaries
  use the session's provider and keep the level.
- **The system prompt is unchanged.** It lists the `umbra session` commands an agent can run on itself,
  and adding `effort` would change the prompt that the evals measure and the golden request files for
  three platforms. `umbra session --help` lists the new command.
- **ACP puts the option in the `thought_level` category**, which is the category the ACP session config
  options define for it, and leaves it out when the model takes no level.

## Not done

- No `/effort` value is saved with a session, so `/resume` starts at the configured level.
- No measurement of the Qwen budgets; the levels are a mapping onto the settings that already exist.
- The inline view has no completion popup; it reads whole lines.

## Tests

- `models::effort` unit tests: every family in the table returns its levels and wire, a vendor
  prefix is stripped, unknown models get guessed profiles, `fit` falls down to the nearest level.
- `providers::effort` unit tests: each wire writes the right request field, checked through the
  real `request_body` of the Anthropic and OpenAI providers.
- `command_service` tests: `/effort` parses, the popup completes arguments for each command.
- An integration test in `tests/` runs the binary with `--effort high` against a recording server
  and checks the request body, and one types `/effort low` at the follow up prompt and checks the
  next request.
- `cargo test --test documentation` for the pages.

## Documentation

`docs/terminal.md` (the command and the popup), `docs/configuration.md` (`effort`),
`docs/command-line.md` (`--effort`, `umbra session effort`), `docs/providers.md` (the table),
`docs/acp.md` (the config option), and the umbra.ing chapter in
`black-rainbow-labs-sites/sites/umbra/src/data/umbraDocumentation.ts`.
