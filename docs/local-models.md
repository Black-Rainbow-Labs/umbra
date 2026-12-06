# Local models

This page explains how to run Umbra against llama.cpp, Ollama, vLLM, LM Studio or any other server
on your machine or network that speaks the OpenAI Chat Completions API. It starts with a worked
example from an empty config to a working model, then covers the context window, the reply limit,
the reasoning budget and how reasoning interacts with the server's prompt cache.

A server on your machine is one whose `base_url` contains `localhost`, `127.0.0.1`, `[::1]` or
`0.0.0.0`. Umbra gives such a server defaults that suit a local model, and the page names each one.
These providers are in [Models and credentials](providers.md), which also explains provider kinds
and credentials.

## A worked example

This example starts from an empty `~/.umbra/config.toml` and ends with a saved default model. The
server is llama.cpp's `llama-server`, started with tool calling turned on:

```bash
llama-server -m qwen3.6-27b.gguf --jinja --port 8081 -c 32768
```

`--jinja` turns on the chat template that tool calling needs. `-c 32768` gives the server a
context window of 32,768 tokens. If your server runs on port 8080, Umbra already has a provider
for it named `local`, and you can skip step 1.

**Step 1. Add a provider for the server.** A provider has a name, a kind and a base URL. Any
server with the Chat Completions API has the kind `openai`.

```text
$ umbra config set providers.llama.kind openai
providers.llama.kind = openai in /home/you/.umbra/config.toml
$ umbra config set providers.llama.base_url http://127.0.0.1:8081/v1
providers.llama.base_url = http://127.0.0.1:8081/v1 in /home/you/.umbra/config.toml
```

**Step 2. Check that the server answers.** `umbra setup --check-only` runs the same three steps as
the Test button and saves nothing. The model name after `llama/` is sent as `model`. llama.cpp
serves one model and ignores the name. Some servers in front of it need the exact name from
`GET /v1/models`.

```text
$ umbra setup --check-only -m llama/qwen3.6-27b
Testing llama/qwen3.6-27b...
  [ok]     credentials: no key needed for a local server
  [ok]     reachability: HTTP 200 in 4 ms, 1 models; llama.cpp: qwen3.6-27b.gguf, context 32768
  [ok]     completion: answered in 0.0 s: Hello.
```

The reachability line shows what Umbra learned from the server. `context 32768` came from
llama.cpp's `GET /props`. If the line says `[failed]`, the server is not running at that address.

**Step 3. Save the model as the default.** `umbra setup -m` runs the test again and, when it
passes, writes `model` to the config file:

```text
$ umbra setup -m llama/qwen3.6-27b
Testing llama/qwen3.6-27b...
  [ok]     credentials: no key needed for a local server
  [ok]     reachability: HTTP 200 in 4 ms, 1 models; llama.cpp: qwen3.6-27b.gguf, context 32768
  [ok]     completion: answered in 0.0 s: Hello.
Saved model = "llama/qwen3.6-27b" in /home/you/.umbra/config.toml
```

The file now holds:

```toml
model = "llama/qwen3.6-27b"

[providers.llama]
base_url = "http://127.0.0.1:8081/v1"
kind = "openai"
```

**Step 4. Run a task.**

```text
$ umbra -y "say hello"
❯ say hello

● Hello.
  session /home/you/.umbra/trajectories/1796593986916.traj.journal.jsonl
```

The server received this request body. The messages and tools are left out here:

```json
{"chat_template_kwargs":{"preserve_thinking":true},"max_tokens":16000,"model":"qwen3.6-27b","stream":true,"stream_options":{"include_usage":true}}
```

Umbra added `max_tokens: 16000` because `max_tokens` is not set and the server is on this
machine. It added `chat_template_kwargs.preserve_thinking` for the same reason. See
[Reasoning and the prompt cache](#reasoning-and-the-prompt-cache).

**Step 5. Tell Umbra the context window and a reasoning budget.** These two settings are optional.
`context_window` matters when the server does not report its window. `reasoning_budget` stops a
thinking model from spending a whole reply on thinking.

```text
$ umbra config set providers.llama.context_window 32768
$ umbra config set providers.llama.reasoning_budget 8000
```

The next request body then has `"thinking_budget":8000` in it. The two sections below explain both
settings.

If the model does not call tools well, ask for actions in plain text with `--text`:

```bash
umbra -m llama/qwen3.6-27b --text "..."
```

## The context window

Umbra needs the model's context window in tokens to decide when to compact the history. For a
provider of the `openai` kind it looks for the number in this order and uses the first one it
finds:

1. `compaction.context_window` in the config file, or `--context-window` on the command line, when it
   is more than 0.
2. `context_window` in the provider's settings.
3. Umbra's own table, which matches the start of the model name: `claude-` is 200,000, `gpt-5` is
   400,000, `gpt-4.1` is 1,047,576, `gpt-4o` is 128,000, `o3` and `o4` are 200,000, and any name that
   ends in `[1m]` is 1,000,000.
4. For a server on this machine, the `n_ctx` that llama.cpp or NInfer reports at `GET /props`.
5. The size the server lists for the model at `GET <base_url>/models`. vLLM, llama.cpp and
   OpenRouter list one. A server that lists one model is taken to be serving it, whatever name
   the run sends.
6. 128,000.

The table matches the part of the model name after the last `/`. A provider of the `anthropic` kind
does not read `context_window` in its provider settings. It uses step 1, then the table in step 3,
then 128,000. `compaction.max_context_tokens` then caps the number, when it is more than 0. See
[Long sessions and compaction](compaction.md).

Set `context_window` in the provider when the server reports no number, or reports the number the
model was trained for and not the number the server was started with.

## Settings for a local server

Set these under `[providers.<name>]`. They apply to providers of the `openai` kind unless the row says
otherwise. The reasoning settings are explained in the sections after the table.

| Setting | Default | What it does |
|---|---|---|
| `max_tokens` | 16,000 for a server on this machine | The most tokens one reply may have. llama.cpp's own default of 8,192 can be used up by thinking alone, so Umbra sends 16,000 |
| `context_window` | unset | The model's context window in tokens. See [The context window](#the-context-window) |
| `stream` | true | Stream replies, so Ctrl+C closes the connection and the server stops generating |
| `extra_body` | none | Fields added to every request, for options this table has no setting for |
| `thinking` | unset | `on`, `off` or `first`. Sends `chat_template_kwargs.enable_thinking`. `first` thinks only on the first request of a turn, the one that answers your message. Unset leaves the choice to the server |
| `reasoning_budget` | unset | The most reasoning tokens one reply may spend. See [A reasoning budget for one reply](#a-reasoning-budget-for-one-reply) |
| `reasoning_budget_after_change` | unset | A second budget for the rest of a turn once the turn has changed a file |
| `reasoning_budget_field` | `thinking_budget` | The request field that carries the budget: `thinking_budget` or `thinking_token_budget` |
| `reply_limit` | unset | The `max_tokens` of an ordinary reply. See [A reply limit](#a-reply-limit) |
| `reply_limit_resend` | `thinking_off` | How the reply after a cut reply is asked for: `thinking_off` or `thinking_on` |
| `send_reasoning` | true | Send each assistant message's reasoning back to the server |
| `reasoning_history` | unset | Send the reasoning back with only the last N assistant messages |
| `reasoning_floor_tokens` | 2,000 | Replies before a floor are sent without their reasoning. See [Which replies keep their reasoning](#which-replies-keep-their-reasoning) |
| `reasoning_floor_keep` | 2 | The last replies that always keep their reasoning |
| `reasoning_floor_share` | 0.15 | The share of the last prompt that the reasoning must reach before the floor moves |
| `reasoning_floor_elide_chars` | unset | A tool call argument longer than this, in a reply before the floor, is sent as its first line and a note |
| `preserve_thinking` | true for a server on this machine, false otherwise | Send `chat_template_kwargs.preserve_thinking: true` |

`thinking = "off"` turns off the reply limit, and Umbra sends no reasoning budget on a request that
has thinking off.

## A reasoning budget for one reply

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
- The budget must be below `max_tokens`, which is 16,000 for a server on this machine when
  `max_tokens` is not set. A larger budget stops Umbra at startup with a message that names both
  values:

  ```text
  umbra: providers.local.reasoning_budget is 20000, which is not below max_tokens 16000. Set reasoning_budget below max_tokens, or leave it unset
  ```

- When `reply_limit` is set below the budget, the budget is not sent on those requests.
- `reasoning_budget_after_change` sets a second budget for the rest of a turn once the turn has
  changed a file. A file counts as changed after an `edit` that succeeded, or after a command whose
  result lists changed files (`environment.change_summary`). The next message you send starts again
  with `reasoning_budget`. `reasoning_budget_after_change` must also be below `max_tokens`, and it
  has no effect without `reasoning_budget`.
- The field name differs by server. NInfer reads `thinking_budget` on `/v1/chat/completions` and
  needs at least 1,024. vLLM reads `thinking_token_budget`, so set `reasoning_budget_field` to that.
  A llama.cpp server sets its budget with its own `--reasoning-budget` flag instead. A server that
  does not know the field may reject the request, so `reasoning_budget` is unset by default.

## A reply limit

`reply_limit` is the `max_tokens` of an ordinary reply. Umbra sends the smaller of `reply_limit` and
`max_tokens`, so a `reply_limit` above `max_tokens` has no effect. It stops a reply that spends all
its tokens thinking. Unset or `0` means no reply limit.

1. A reply cut at the limit while the model was still thinking is kept in the history with its
   reasoning and without its text or tool calls.
2. Umbra adds this message for the model: "Your thinking reached the limit for one reply. Act now:
   send the next command, or the final answer if you are finished."
3. The next request has the normal `max_tokens`. With `reply_limit_resend = "thinking_off"`, the
   default, that request also sends `chat_template_kwargs.enable_thinking: false`, so the model acts
   on the thinking it already did. `thinking_on` leaves thinking on.
4. Compaction summaries always have the normal `max_tokens`.
5. After a cut reply with no reasoning in it, the limit is not sent again for the rest of the
   session, because a model that does not think gains nothing from it.

On the local Qwen model the eval suite uses, a limit of 4,000 lowered reasoning tokens by about 15%
and the hard tier pass rate by about 7 points. For that reason `reply_limit` is not on by default.

## Reasoning and the prompt cache

A local model such as Qwen streams its reasoning before its answer, in a field named
`reasoning_content` or `reasoning`. Umbra sends that text back with the assistant message, byte for
byte and under the same field name, so the server renders the history exactly as it generated it and
its prompt cache matches the whole conversation. For a server on this machine, Umbra also sends
`chat_template_kwargs.preserve_thinking: true`, which asks a Qwen style chat template to keep the
reasoning of earlier turns. `send_reasoning = false` turns the first behavior off, and
`preserve_thinking = false` turns the second off.

### Which replies keep their reasoning

Sending all the reasoning back makes every request longer. The reasoning floor limits that without
breaking the server's cache. Replies before the floor are sent without their reasoning, and the
floor moves only in steps, so the requests between two moves share their beginning and the
server's prompt cache holds.

- `reasoning_floor_tokens` (default 2,000) sets how much reasoning must be removable before the floor
  moves. The floor moves to the last `reasoning_floor_keep` replies (default 2) only when that would
  remove at least this many reasoning tokens and at least `reasoning_floor_share` (default 0.15) of
  the last prompt. A value of 0 sends the reasoning with every reply.
- `reasoning_floor_elide_chars` works with `reasoning_floor_tokens`. In replies before the floor, a
  tool call argument longer than this many characters is sent as its first line and a note giving how
  many characters were left out. The argument text that would be cut counts toward the floor at 4
  characters a token, so a session that writes large files and reasons little also moves the floor.
  The session keeps the whole argument.
- `reasoning_history` sends the reasoning back with only the last N assistant messages. When only
  `reasoning_history` is set, it is used instead of the floor. The session keeps all of the reasoning.

## Effort on a local server

`/effort`, `--effort` and the `effort` setting work on a local server. Umbra turns the level into the
`thinking` setting and a reasoning budget, and the level replaces `reasoning_budget` and clears
`reasoning_budget_after_change`. See [Thinking effort](effort.md#a-server-on-this-machine) for the table.

## What the trajectory records

Each assistant message in the trajectory keeps a timing record in `extra.timing`: the total time and
the time to the first token. The server's own `timings` object, when it sends one, stays in
`extra.response.timings`. The trajectory's `model_stats` adds up `cache_read_tokens` and
`reasoning_tokens`, so a run's cache hit rate can be read from the file. See [Cost and usage](cost.md).

## Images

A llama.cpp server reads images only when it runs with a vision projector (`--mmproj`). NInfer's
gateway on this machine reads them. A server that cannot read images answers the request with an error, and the run ends with `ModelError`. See
[Images](images.md).
