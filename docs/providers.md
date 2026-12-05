# Models

Umbra talks to two kinds of API, plus a scripted one for tests.

| Kind | API | Used for |
|---|---|---|
| `anthropic` | Anthropic Messages API, `POST /v1/messages` | Claude |
| `openai` | OpenAI Chat Completions, `POST /chat/completions` | llama.cpp, Ollama, vLLM, LM Studio, OpenAI, OpenRouter, and anything else with that API |
| `replay` | none | Returns replies from a JSON file, for tests and demos |

Choose a model with `-m provider/model`. The provider is a name from the table below or from your
config. A model can also have a short name:

```toml
model = "opus"                       # a name from [models], or provider/model

[models.opus]
provider = "anthropic"
model = "claude-opus-5-5"
label = "Opus 5.5"                   # optional, shown in the pickers

[models.qwen]
provider = "local"
model = "qwen3.6-27b"
```

`-m opus`, `UMBRA_MODEL=opus` and `model = "opus"` all look the name up in `[models.<name>]`
first. A value that is not a name is read as `provider/model`, and a bare `claude-...` name means
the `anthropic` provider. The older form, `models = ["local/qwen"]`, still works. Both forms fill
the `/model` picker in the fullscreen view, which lists the named models, then the listed ones,
then the current model if it is in neither, and ends with `Other...` for a `provider/model` typed
by hand. Choosing a model checks its credential and switches the model for the rest of the session
without changing the config file. See [the terminal view](terminal.md#pickers).

`umbra models` lists the default model, the named models, and the models Umbra knows a label and a
price for. A named model with no provider, no model, or a provider the config does not define is
listed as not usable, and pickers leave it out:

```text
named models ([models.<name>] in the config)
  claude-desktop   claude-desktop/claude-opus-5-5
  haiku            not usable: model is not set. Set it with umbra config set models.haiku.<provider|model> <value>
```

With no config file it lists:

```text
$ umbra models
default  (none; run umbra setup)

known models (use as provider/model, for example anthropic/claude-haiku-5-5)
  Fable 5.2    anthropic  claude-fable-5-2
  Opus 5.5     anthropic  claude-opus-5-5
  Sonnet 5.5   anthropic  claude-sonnet-5-5
  Haiku 5.5    anthropic  claude-haiku-5-5
  GPT-5        openai     gpt-5
  GPT-4.1      openai     gpt-4.1
  GPT-4o       openai     gpt-4o
  o3           openai     o3
```

| Provider | Kind | Base URL | Key read from |
|---|---|---|---|
| `anthropic` | anthropic | `https://api.anthropic.com` | `ANTHROPIC_API_KEY`, then your Claude Code login |
| `openai` | openai | `https://api.openai.com/v1` | `OPENAI_API_KEY` |
| `openrouter` | openai | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| `local` | openai | `http://localhost:8080/v1` | `LOCAL_API_KEY` (usually unset) |
| `ollama` | openai | `http://localhost:11434/v1` | `OLLAMA_API_KEY` (usually unset) |
| `replay` | replay | none | none; the model name is the path to the script |

## Claude

```bash
umbra -m anthropic/claude-haiku-5-5 "..."
umbra -m claude-sonnet-5-5 "..."      # a bare claude- name means the anthropic provider
```

Umbra finds a credential in this order:

1. `api_key` or the variable named by `api_key_env` in the provider config (`ANTHROPIC_API_KEY`
   by default), sent as `x-api-key`.
2. `ANTHROPIC_AUTH_TOKEN`, sent as a bearer token.
3. The login Claude Code saved, but only when `base_url` is `https://api.anthropic.com`. It is sent
   as a bearer token with the
   `oauth-2025-04-20` beta header. Requests made with this login must start their system prompt
   with Claude Code's identity line, and Umbra adds it. Umbra only reads this file. It never
   refreshes the token, because a refresh replaces the refresh token Claude Code depends on. When
   the token has expired, run `claude` once to refresh it. Umbra reads the login from
   `~/.claude/.credentials.json`, and on macOS, where Claude Code keeps it in the Keychain, from the
   `Claude Code-credentials` Keychain entry through `/usr/bin/security`.

Set `auth = "api_key"` to use only a key, or `auth = "claude_code"` to use only the Claude Code
login.

A provider whose `base_url` names another host, such as a company gateway, never gets the Claude
Code login unless it sets `auth = "claude_code"`. Without a key, Umbra stops before it sends
anything:

```text
Umbra cannot use anthropic/claude-haiku-5-5 yet: no API key for gateway.example.com: set ANTHROPIC_API_KEY, or set auth = "claude_code" on the provider to send your Claude Code login there
```

An HTTP error from any provider names the host that sent it, such as
`HTTP 401 from gateway.example.com: {"message":"Unauthorized"}`.

**Weekly usage.** When the session uses the Claude Code login (or `ANTHROPIC_AUTH_TOKEN`), the
status bar shows the share of the weekly limit used, as `week ███░░░ 23%`. Umbra asks
`https://api.anthropic.com/api/oauth/usage` with the login's token, at most every 180 seconds, and
shows the `seven_day` value. After an HTTP 429 Umbra keeps the last value, draws it dim, and waits
2, 5, 10, 20 and then 30 minutes between polls. After an HTTP 401 the bar is hidden and Umbra asks
again after 5 minutes. A session that uses an API key or a local server shows no bar. The token is
sent only to `api.anthropic.com`, never to a `base_url` from a config file. `usage.enabled = false`
turns the polling and the bar off.

What Umbra sends:

- `"stream": true`, unless `stream = false`. See [streaming and Ctrl+C](#streaming-and-ctrlc).
- `max_tokens` from the model's largest output in Umbra's model list when the request streams:
  128,000 for every current Claude model. A model Umbra does not know, and a request that does not
  stream, get 16,000. A `max_tokens` setting always wins.
- The `thinking-token-count-2026-05-13` beta header on a streamed request to a Claude model. While
  the model thinks, the API then sends its estimate of the thinking tokens about once a second, and
  the status bar shows it. If a server refuses the beta with HTTP 400, Umbra sends the request again
  without it and leaves it out for the rest of the session.
- `cache_control: {"type": "ephemeral"}` on the end of the system text that is the same in every
  session, on the end of the newest message, and on the end of the task message until compaction
  has masked an output. After that the task's breakpoint moves to the user message that holds the
  newest masked output, because a later mask pass changes only newer outputs and the request after
  it then reads the masked part from the cache. On the request where a mask pass moved that
  point, the old point keeps its breakpoint too, because the API looks for an earlier cache entry
  only 20 blocks back from a breakpoint. The
  working directory and the other lines that differ between sessions (the
  `<system_information>` part of the system prompt and what follows it) go in a system block after
  the first breakpoint, so a session started in another folder reads the tools and the fixed
  instructions from the cache. The trajectory shows it working: each call reads the previous
  call's tokens from the cache.
- In the reply style, a `bash` description that says how a call relates to the turn: "Runs one bash
  command in the working directory and returns its output and return code. The shell keeps its
  folder and exported variables from one call to the next. A command that waits for input or never
  exits is stopped at the timeout. Each call is one step of your turn. When the request is done, or
  the user says to stop or wait at some point, reply with no tool call: that ends the turn. Words
  in a request that tell you how to work or when to end your turn, such as "then stop", "then wait
  for me" or "nothing else", are instructions to you: do not write them into a file unless the user
  marks them as content, for example with quotes." With
  the one line description other providers get ("Execute a bash command"), Haiku 5.5 wrote the
  words of a request that tell it when to stop into the file the request named.
- Tools without `strict: true`. On Claude Haiku 5.5 strict mode added about 400 ms before the
  first streamed event of every request. A call whose arguments do not match the schema gets the
  format error reply, which happened once in about 4,500 requests.
- No finish check message: `requirement_check` is `auto`, which is `off` for this provider.
- No `thinking` field. Current Claude models think adaptively when it is left out, and `effort` sets
  how much. The system prompt for a Claude model leaves out the paragraph that asks a local model
  to keep its thinking short.
- No `temperature` unless you set one. Current Claude models reject any value other than the
  default.
- `output_config.effort` when `effort` is set.
- Each assistant reply goes back exactly as the API returned it, thinking blocks included,
  because current models reject a changed thinking block.

## Local models with llama.cpp

Start `llama-server` with tool calling turned on (`--jinja`), then:

```bash
umbra -m local/qwen "..."
```

The model name after `local/` is sent as `model`. llama.cpp serves one model and ignores the
name; some servers in front of it need the exact name from `GET /v1/models`. If the model does not
do tool calling well, use text mode:

```bash
umbra -m local/qwen --text "..."
```

To point at a different server, add a provider:

```toml
[providers.box]
kind = "openai"
base_url = "http://192.168.1.20:8080/v1"
max_tokens = 8192
extra_body = { chat_template_kwargs = { enable_thinking = false } }
```

`extra_body` fields are added to every request, which is how to pass server specific options.

### A reasoning budget for one reply

A thinking model can spend a whole reply on reasoning and reach `max_tokens` before it writes a
command. `reasoning_budget` asks the server to stop the thinking earlier. At the budget the server
adds a closing sentence and the end of the thinking to the same reply, and the model writes its
answer from what it has thought. There is no second request and the prompt does not change, so the
prompt cache still matches.

```toml
[providers.local]
kind = "openai"
base_url = "http://127.0.0.1:8080/v1"
reasoning_budget = 8000
```

- Umbra sends the budget on the requests of the agent loop only. A compaction summary and a session
  title never carry it, and neither does a request with thinking off.
- The budget must be below `max_tokens` (16,000 for a server on this machine when `max_tokens` is
  not set). A larger budget stops Umbra at startup with a message that names both values.
- When `reply_limit` is set below the budget, the budget is not sent on those requests.
- `reasoning_budget_after_change` sets a second budget for the rest of a turn once the turn has
  changed a file: an `edit` that succeeded, or a command whose result lists changed files
  (`environment.change_summary`). The next message you send starts again with
  `reasoning_budget`. It also must be below `max_tokens`, and it has no effect without
  `reasoning_budget`.
- The field name differs by server. NInfer reads `thinking_budget` on `/v1/chat/completions` and
  needs at least 1,024. vLLM reads `thinking_token_budget`. A llama.cpp server sets its budget with
  its own `--reasoning-budget` flag instead. A server that does not know the field may reject the
  request, so the setting is unset by default.

### Reasoning and the prompt cache

A local model such as Qwen streams its reasoning before its answer, in a field named
`reasoning_content` or `reasoning`. Umbra sends that text back with the assistant message, byte for
byte and under the same field name, so the server renders the history exactly as it generated it
and its prompt cache matches the whole conversation. For a server on this machine (`localhost`,
`127.0.0.1`, `[::1]` or `0.0.0.0`), Umbra also sends `chat_template_kwargs.preserve_thinking: true`,
which asks a Qwen style chat template to keep the reasoning of earlier turns.

| Setting | Default | What it does |
|---|---|---|
| `send_reasoning` | true | Send each assistant message's reasoning back to the server |
| `reasoning_floor_tokens` | 2000 | Replies before a floor are sent without their reasoning. The floor moves to the last `reasoning_floor_keep` replies (default 2) only when that would remove at least this many reasoning tokens and at least `reasoning_floor_share` (default 0.15) of the last prompt, so the requests between two moves share their beginning and the server's prompt cache holds. 0 sends the reasoning with every reply. When only `reasoning_history` is set, it is used instead |
| `reasoning_floor_elide_chars` | unset | With `reasoning_floor_tokens`: in replies before the floor, a tool call argument longer than this many characters is sent as its first line and a note giving how many characters were left out. The argument text that would be cut counts toward the floor at 4 characters a token, so a session that writes large files and reasons little also moves it. The session keeps the whole argument |
| `reasoning_history` | unset | Send the reasoning back with only the last N assistant messages; older messages are sent without it. The session keeps all of it |
| `preserve_thinking` | true for a server on this machine, false for any other | Send `chat_template_kwargs.preserve_thinking: true` |

Each assistant message in the trajectory keeps a timing record in `extra.timing`: the total time,
the time to the first token, and the server's own `timings` object when it sends one. The
trajectory's `model_stats` adds up `cache_read_tokens` and `reasoning_tokens`, so a run's cache hit
rate can be read from the file.

## Effort

`effort` in the config, `--effort` on the command line and `/effort` in a session set how much the
model thinks. The levels are `none`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`, and
`default` sends nothing. Each model maker reads effort in a different field and takes a different
set of levels, so Umbra looks the model up in this table:

| Models | Field sent | Levels | The model's own default |
|---|---|---|---|
| Claude Fable, Mythos, Opus and Sonnet 5.x, Haiku 5.5, Opus 4.7 and 4.8 | `output_config.effort` | low, medium, high, xhigh, max | high; medium for Opus 5.5 and Haiku 5.5 |
| Claude Opus 4.6 and Sonnet 4.6 | `output_config.effort` | low, medium, high, max | high |
| Claude Opus 4.5 | `output_config.effort` | low, medium, high | high |
| GPT-6 Astra and Sol | `reasoning_effort` | low, medium, high, xhigh, max | medium |
| Other GPT-6 models | `reasoning_effort` | none, low, medium, high, xhigh, max | medium |
| GPT-5.5 and GPT-5.6 | `reasoning_effort` | low, medium, high, xhigh, max | medium |
| GPT-5.2, 5.3 and 5.4 | `reasoning_effort` | none, low, medium, high, xhigh | none |
| GPT-5.1 | `reasoning_effort` | none, low, medium, high | none |
| GPT-5 | `reasoning_effort` | minimal, low, medium, high | medium |
| o1, o3, o4, and OpenAI's open weight models | `reasoning_effort` | low, medium, high | medium |
| GLM 5.3 and later | `reasoning_effort` | low, high, max | max |
| GLM 5.2 | `reasoning_effort` | none, minimal, low, medium, high, xhigh, max | max |
| Earlier GLM models | `thinking.type`, disabled or enabled | none, high | high |
| DeepSeek | `reasoning_effort`, and `thinking.type = disabled` for none | none, low, high, max | high |
| Kimi K3 | `reasoning_effort` | low, high, max | max |
| Kimi K2 | `thinking.type`, disabled or enabled | none, high | high |
| Gemini 2.5 | `reasoning_effort` | none, low, medium, high | |
| Gemini 3 and later | `reasoning_effort` | low, medium, high | |
| Qwen on Alibaba Model Studio | `enable_thinking` and `thinking_budget` | none, low, medium, high | high |
| Any model on a server on this machine that is not in this table, and Qwen or GLM there | `chat_template_kwargs.enable_thinking` and the [reasoning budget](#a-reasoning-budget-for-one-reply) | none, low, medium, high | |
| Any model through OpenRouter | `reasoning.effort` | the model's levels from this table, or all seven for a model not in it | |

Claude models before Opus 4.5, Sonnet 4.5 and Haiku 4.5, and the GPT-4 models, take no level, so
nothing is sent for them.

On a server on this machine, and on Model Studio, the levels stand for thinking and a reasoning
budget:

| Level | Thinking | Reasoning budget |
|---|---|---|
| none | off | none |
| low | on | 2,000 tokens |
| medium | on | 8,000 tokens |
| high | on | none |

A model that is not in the table gets a guess: `low` to `max` as `output_config.effort` for an
`anthropic` provider, `low`, `medium` and `high` as `reasoning_effort` for any other OpenAI
compatible server. `/effort` says when the levels are a guess and takes any of the seven.

A level the model does not take is sent as the nearest level the model takes below it, so `xhigh`
is `high` on GPT-5.1. A level that asks for some thinking is never sent as `none`: `low` on a model
that only turns thinking on or off turns it on. After `/model` switches to a model that takes a
different set, a notice says which level is sent:

```text
· effort xhigh is high for fake/gpt-5.1
```

The session title and the memory notes are asked for without the effort level.

## Provider settings

| Setting | Meaning |
|---|---|
| `kind` | `anthropic`, `openai` or `replay` |
| `base_url` | The API's base URL |
| `api_key_env` | The environment variable holding the key |
| `api_key` | The key itself. Prefer `api_key_env`, so the key is not stored in a file. |
| `auth` | Anthropic only: `auto`, `api_key` or `claude_code` |
| `headers` | Extra request headers |
| `max_tokens` | The reply length limit. For a server on this machine Umbra sends 16,000 when this is not set, because llama.cpp's own default of 8192 can be used up by thinking alone. Other OpenAI compatible servers get no limit unless this is set. Anthropic gets the model's largest output (128,000 for current Claude models) when the request streams, and 16,000 otherwise. |
| `temperature` | Only sent when set |
| `effort` | Anthropic only: `low`, `medium`, `high`, `xhigh` or `max`. The top level `effort` setting, `--effort` and `/effort` override it. See [Effort](#effort) |
| `input_cost_per_mtok`, `output_cost_per_mtok` | Dollars per million tokens, for a model Umbra has no price for |
| `extra_body` | Fields added to every request body |
| `max_retries` | Retries after the first attempt (default 9) |
| `stream` | Stream replies (default true). Set it to false for an OpenAI compatible server that rejects `stream` or `stream_options`, or for a proxy in front of Anthropic that cannot pass an event stream through. |
| `send_reasoning` | OpenAI compatible servers only: send the streamed reasoning back with each assistant message (default true) |
| `reasoning_history` | OpenAI compatible servers only, with `send_reasoning`: send the reasoning back with only the last N assistant messages of the history (default unset, every message). A long turn then carries less text in each request, and the server's prompt cache starts again from the oldest message that changed |
| `preserve_thinking` | OpenAI compatible servers only: send `chat_template_kwargs.preserve_thinking: true` (default true for a server on this machine) |
| `reply_limit` | OpenAI compatible servers only: the `max_tokens` of an ordinary reply, below `max_tokens`. A reply cut at this limit while the model was still thinking is kept in the history with its reasoning and without its text or tool calls, the model is told "Your thinking reached the limit for one reply. Act now: send the next command, or the final answer if you are finished.", and the next request has the normal `max_tokens`. Compaction summaries always have the normal `max_tokens`. Unset or `0` means no reply limit, and `thinking = "off"` turns it off. On the local Qwen model the eval suite uses, a limit of 4,000 lowered reasoning tokens by about 15% and the hard tier pass rate by about 7 points, so it is not on by default. After a cut reply with no reasoning in it, the limit is not sent again for the rest of the session, because a model that does not think gains nothing from it. |
| `reply_limit_resend` | `thinking_off` (the default) asks the reply after a cut with `chat_template_kwargs.enable_thinking: false`, so it acts on the thinking it already did. `thinking_on` leaves thinking on. |
| `reasoning_budget` | OpenAI compatible servers only: the most reasoning tokens one reply may spend. Umbra sends it in the field named by `reasoning_budget_field`, and a server that supports it ends the thinking at that many tokens inside the same reply. See [a reasoning budget for one reply](#a-reasoning-budget-for-one-reply). Unset or `0` sends nothing. |
| `reasoning_budget_after_change` | The reasoning budget once the current turn has changed a file, in place of `reasoning_budget`. Unset or `0` keeps `reasoning_budget` for the whole turn |
| `reasoning_budget_field` | The request field that carries `reasoning_budget`: `thinking_budget` (the default, NInfer) or `thinking_token_budget` (vLLM) |
| `replay_file` | Replay only: the script file |

## Testing a provider

In the `/config` modal, every provider has a Test button. It runs three steps on a worker thread and
shows one line for each:

1. Credentials: which credential was found (an API key from the config, an environment variable, or
   the Claude Code login and when it expires). The value is never shown. A token sent to a host
   other than `api.anthropic.com` names that host.
2. Reachability: for an OpenAI compatible server, `GET <base_url>/models` with the HTTP status, the
   time taken and the number of models listed. For llama.cpp, `GET /props` is also tried and shows
   the loaded model and the context size. For an Anthropic provider whose `base_url` is another
   host, `GET <base_url>` with no credential, which passes when the host answers with any status.
   An Anthropic provider on `api.anthropic.com` skips this step.
3. Completion: a one message "Say hello." request to the provider's model, with the time taken and
   the first 60 characters of the reply, or the HTTP status and the first line of the error.

`umbra setup` runs the same three steps before it saves a model. `umbra setup --check-only -m
<model>` runs them and saves nothing, so checking a model does not change the default:

```text
$ umbra setup --check-only -m anthropic/claude-haiku-5-5
Testing anthropic/claude-haiku-5-5...
  [ok]     credentials: Claude Code login, expires in 5h 12m, sent to 127.0.0.1
  [ok]     reachability: 127.0.0.1 answered HTTP 401 in 9 ms
  [failed] completion: HTTP 401 from 127.0.0.1: {"message":"Unauthorized","errorType":"UNAUTHORIZED"}
```

## Streaming and Ctrl+C

Every request runs on a worker thread, and Umbra checks for Ctrl+C every 100 ms while it waits, so
an interrupt never waits for the model to finish.

OpenAI compatible servers are streamed by default (`"stream": true` with
`"stream_options": {"include_usage": true}`). Umbra joins the chunks, tool call deltas included, into
the same reply a whole response would have given, so the trajectory looks the same either way. When
you press Ctrl+C, Umbra drops the stream, which closes the connection at the next chunk, and
llama.cpp and NInfer stop generating. Without streaming the server would keep generating the
abandoned reply, and a server with one slot would make the next request wait for it.

Anthropic requests are streamed too. Umbra joins the Messages API events (`message_start`,
`content_block_start`, the text, thinking, signature and tool input deltas, `message_delta`) into
the reply the API sends without streaming, so the trajectory looks the same either way. A reply is
used only after `message_stop`. An `error` event in the middle of a stream, such as
`overloaded_error`, and a stream that ends before `message_stop` are retried like any other failed
request, and the part of the reply that arrived is dropped. A request that gets no reply at all,
as when the other end closed an idle kept alive connection, is sent again at once on a new
connection, without the retry delay. On Ctrl+C Umbra drops the stream, which
closes the connection. With `stream = false` the request waits for the whole reply, and on Ctrl+C
the API finishes the abandoned reply, up to `max_tokens`, and its cost is not added to the run's
total.

Each call's `timing` in the trajectory has `total_ms`, `first_token_ms` (the first text, thinking,
signature or tool input) and, for Anthropic, `first_event_ms` (the first delta of any kind, which is
usually a thinking token estimate).

## Images

| Provider | A user message with images | A tool result with images |
|---|---|---|
| `anthropic` | `image` blocks with a base64 `source`, then the text | `tool_result.content` holds the text block and the image blocks |
| `openai` | `image_url` parts with `data:` URLs, then the text | The `tool` message keeps the text. A user message with every image of that step, starting `Images returned by the tools above:`, follows the last tool message, because a `tool` message can only hold text. |

A llama.cpp server reads images only when it runs with a vision projector (`--mmproj`). NInfer's
gateway on this machine reads them. A server that cannot read images answers the request with an
error, and the run ends with `ModelError`.

## Retries

A call that fails with HTTP 408, 409, 429 or 5xx, or never reaches the server, is retried after 4,
8, 16, 32 seconds and then every 60 seconds, up to 10 attempts in all. These are mini-swe-agent's
numbers. Ctrl+C during a wait stops the retries. Authentication errors, bad requests and unknown models fail at once. A run whose model
call still fails ends with the exit status `ModelError`.

## Cost

Cost is worked out from the token counts in each reply and a price table, in dollars per million
tokens:

| Model | Input | Output | Cache read | Cache write |
|---|---|---|---|---|
| `claude-fable-5-1` | 10.00 | 50.00 | 0.25 | 12.50 |
| `claude-fable-5`, which covers `claude-fable-5-2` | 10.00 | 50.00 | 1.00 | 12.50 |
| `claude-opus-5-5` | 4.00 | 20.00 | 0.20 | 5.00 |
| `claude-sonnet-5-5` | 2.00 | 10.00 | 0.20 | 2.50 |
| `claude-haiku-5-5` | 0.10 | 0.50 | 0.01 | 0.125 |

Older Claude models are in the table too (`src/services/providers/pricing.rs`). A model with no
price, such as a local one, costs 0. Set `input_cost_per_mtok` and `output_cost_per_mtok` to track
the cost of any other paid model.

## Replay scripts

A replay script is a JSON array. Each entry is the model's next reply: a string for text mode, or
an object with `content` and `tool_calls`.

```json
[
  { "content": "Looking around.", "tool_calls": [{ "name": "bash", "arguments": { "command": "ls" } }] },
  { "content": "Done.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
]
```

```bash
umbra -m replay/script.json -y "anything"
```

An object can also have `"sleep_ms"`, which makes that call wait like a slow model; Ctrl+C ends the
wait. `{"error": {"status": 400, "body": "prompt is too long"}}` makes the call fail the way a server
would. With `UMBRA_REPLAY_RECORD=<file>` every request is added to the file as one JSON line, with
each message's images listed by type, size and source instead of their data.
