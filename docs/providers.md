# Models and credentials

This page explains how to give Umbra a model and the credential that model needs. It covers adding
an API key, every provider Umbra knows, the settings of a provider, testing a provider, streaming,
retries and the prompt cache. A provider is a name for an API address, a kind of API and a
credential.

## Add an API key

A key reaches Umbra in one of three ways. Use the first one that fits.

| Way | What to do | Where the key is kept |
|---|---|---|
| An environment variable | Set the variable the provider reads, such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`, before you start Umbra | In your shell, not in a file Umbra writes |
| `umbra setup` | Run `umbra setup`, choose a provider, and paste the key when Umbra asks | In `~/.umbra/config.toml`, as plain text |
| The config file | Run `umbra config set providers.<name>.api_key <key>`, or write `api_key` under `[providers.<name>]` by hand | In `~/.umbra/config.toml`, as plain text |

The environment variable for each provider is in [the table of providers](#the-providers). To set
one for a single terminal:

```bash
export OPENAI_API_KEY=sk-example-key-1234
umbra -m openai/gpt-5 "explain this repository"
```

```powershell
$env:OPENAI_API_KEY = "sk-example-key-1234"
```

`umbra setup` asks for a key only when the provider needs one, the provider's variable is not set,
and you did not pass `-m`. This run chose option 4, took the default model name with Enter, and
pasted a key:

```text
$ umbra setup --no-test
Which model should Umbra use?
  1. Anthropic Claude (an API key, or your Claude Code login)
  2. A local llama.cpp server on http://localhost:8080
  3. Ollama on http://localhost:11434
  4. OpenAI (an API key)
  5. OpenRouter (an API key)
Number [1]: Model name [gpt-5]: OPENAI_API_KEY is not set. Umbra reads the key from it. You can set it in your shell profile,
or paste the key here to save it in ~/.umbra/config.toml (Enter to skip): Saved model = "openai/gpt-5" in /home/you/.umbra/config.toml
```

The prompts and the default model name for each choice are:

| Choice | Provider | Model name if you press Enter | Key variable |
|---|---|---|---|
| 1 | `anthropic` | `claude-sonnet-5-5` | `ANTHROPIC_API_KEY` |
| 2 | `local` | `local-model` | none |
| 3 | `ollama` | `llama3.3` | none |
| 4 | `openai` | `gpt-5` | `OPENAI_API_KEY` |
| 5 | `openrouter` | `anthropic/claude-sonnet-5-5` | `OPENROUTER_API_KEY` |

With choice 1, if Claude Code's login is saved, Umbra prints `Found your Claude Code login; Umbra will
use it.` and asks for no key. With `-m`, `umbra setup` asks nothing and saves no key. Before it saves
anything, `umbra setup` tests the model and exits with 1 when the credential is missing or the test
fails. See [Testing a provider](#testing-a-provider).

The file `~/.umbra/config.toml` then holds the key next to the model. `umbra setup` keeps every other
setting that was already in the file. [Files Umbra keeps](files.md) lists every file Umbra writes.

```toml
model = "openai/gpt-5"

[providers.openai]
api_key = "sk-example-key-1234"
```

Umbra never prints a saved key. `umbra config` shows it as `(set)`. `umbra config get`,
`umbra config list` and the `/config` modal show eight dots and the last four characters, or only
dots when the key has 8 characters or fewer. If both a saved `api_key` and the
environment variable exist, the saved `api_key` is used.

Claude has a fourth credential, the login Claude Code saved. See [Claude](#claude). A server on your
machine needs no key. See [Local models](local-models.md).

## The providers

Umbra knows these providers without any configuration. A provider in your config file with the
same name keeps all of its own settings. Umbra only fills in `kind`, `base_url` and `api_key_env`
when the file leaves them out.

| Provider | Kind | Base URL | Key read from |
|---|---|---|---|
| `anthropic` | `anthropic` | `https://api.anthropic.com` | `ANTHROPIC_API_KEY`, then `ANTHROPIC_AUTH_TOKEN`, then your Claude Code login |
| `openai` | `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` |
| `openrouter` | `openai` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| `local` | `openai` | `http://localhost:8080/v1` | `LOCAL_API_KEY`, which is usually unset |
| `ollama` | `openai` | `http://localhost:11434/v1` | `OLLAMA_API_KEY`, which is usually unset |
| `replay` | `replay` | none | none. The model name is the path to a script |

The kind says which API Umbra speaks.

| Kind | API | Used for |
|---|---|---|
| `anthropic` | Anthropic Messages API, `POST /v1/messages` | Claude |
| `openai` | OpenAI Chat Completions, `POST /chat/completions` | llama.cpp, Ollama, vLLM, LM Studio, OpenAI, OpenRouter, and any other server with that API |
| `replay` | none | Returns replies from a JSON file, for tests and demos. See [Repository and building](repository.md) |

To add a provider of your own, give it a name and a kind and a base URL:

```toml
[providers.gateway]
kind = "openai"
base_url = "https://llm.example.com/v1"
api_key_env = "GATEWAY_API_KEY"
```

A provider of the `openai` kind whose `base_url` is not on your machine must have a key. The
addresses that count as on your machine for this check are `localhost`, `127.0.0.1` and `[::1]`.
The address `0.0.0.0` counts as on your machine everywhere else in Umbra, but this check treats it as
a remote server and asks for a key. Without a key Umbra stops before it sends anything:

```text
$ umbra -m openai/gpt-5 "hello"
umbra: no API key for provider 'openai': set OPENAI_API_KEY or api_key in ~/.umbra/config.toml
```

## Choose a model

Choose a model with `-m provider/model`. The provider is a name from the table above or from your
config. The model is everything after the first `/`, so an OpenRouter model is
`-m openrouter/anthropic/claude-sonnet-5-5`. A bare `claude-...` name means the `anthropic`
provider. A bare name that does not start with `claude` is refused with a message that asks for a
provider prefix.

A model can also have a short name, set in a `[models.<name>]` table. See [the glossary](glossary.md)
for named models.

```toml
model = "opus"                       # a name from [models], or provider/model

[models.opus]
provider = "anthropic"
model = "claude-opus-5-5"
label = "Opus 5.5"                   # optional, shown in the pickers

[models.qwen]
provider = "llama"
model = "qwen3.6-27b"
```

`-m opus`, `UMBRA_MODEL=opus` and `model = "opus"` all look the name up in `[models.<name>]` first.
A value that is not a name is read as `provider/model`. The older form, `models = ["local/qwen"]`,
still works, but one file cannot hold both forms, because TOML does not allow a key to be a list
and a table.

`umbra models` lists the default model, the named models, the listed models from `models = [...]`,
and the models Umbra knows a label for. A config with `models = ["local/qwen", "ollama/llama3.3"]`
prints a section like this between the default and the known models:

```text
listed models
  local/qwen
  ollama/llama3.3
```

A named model with no provider, no model, or a provider the config does not define is listed as not
usable, and the pickers leave it out. This config has a broken named model:

```text
$ umbra models
default  opus

named models ([models.<name>] in the config)
  broken           not usable: no provider named nowhere. Set it with umbra config set models.broken.<provider|model> <value>
  opus             anthropic/claude-opus-5-5
  qwen             llama/qwen3.6-27b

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

With no config file, the first line is `default  (none; run umbra setup)`.

The `/model` picker in the fullscreen view lists the named models, then the listed models, then the
known models of each provider that points at the model maker's own API and has a credential, then
the current model if it is in none of those. It ends with `Other...` for a `provider/model` typed by
hand. Choosing a model checks its credential and switches the model for the rest of the session
without changing the config file. See [the terminal view](terminal.md).

## Claude

```bash
umbra -m anthropic/claude-haiku-5-5 "..."
umbra -m claude-sonnet-5-5 "..."      # a bare claude- name means the anthropic provider
```

Umbra finds a credential for the `anthropic` provider in this order:

1. `api_key` in the provider config, or else the variable named by `api_key_env`
   (`ANTHROPIC_API_KEY` by default). It is sent as `x-api-key`.
2. `ANTHROPIC_AUTH_TOKEN`, sent as a bearer token.
3. The login Claude Code saved, but only when `base_url` is `https://api.anthropic.com`.

The Claude Code login is read from `~/.claude/.credentials.json`. On macOS, where Claude Code keeps
it in the Keychain, it is read from the `Claude Code-credentials` Keychain entry through
`/usr/bin/security`. Umbra sends it as a bearer token with the `oauth-2025-04-20` beta header, and
adds Claude Code's identity line at the start of the system prompt, because requests made with this
login must start that way. Umbra only reads the file. It never refreshes the token, because a
refresh replaces the refresh token that Claude Code depends on. When the token has expired, run
`claude` once to refresh it.

Set `auth = "api_key"` to use only a key, or `auth = "claude_code"` to use only the Claude Code
login.

A provider whose `base_url` names another host, such as a company gateway, never gets the Claude
Code login unless it sets `auth = "claude_code"`. Without a key, Umbra stops before it sends
anything:

```text
Umbra cannot use anthropic/claude-haiku-5-5 yet: no API key for gateway.example.com: set ANTHROPIC_API_KEY, or set auth = "claude_code" on the provider to send your Claude Code login there
```

With no key and no Claude Code login at all, the message is
`no Anthropic credential found. Set ANTHROPIC_API_KEY, or sign in to Claude Code (run claude) so its login is saved`.
An HTTP error from any provider names the host that sent it, such as
`HTTP 401 from gateway.example.com: {"message":"Unauthorized"}`.

When the session uses the Claude Code login or `ANTHROPIC_AUTH_TOKEN`, the status bar also shows
how much of your weekly Claude limit is used. See [Cost and usage](cost.md#weekly-usage).

### What Umbra sends to a Claude model

- `"stream": true`, unless `stream = false`. See [Streaming and Ctrl+C](#streaming-and-ctrlc).
- `max_tokens` from the model's largest output in Umbra's model list when the request streams. That
  list has an entry for `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` and
  `claude-haiku-5-5`, and each allows 128,000. Any other model, and any request that does not
  stream, gets 16,000. A `max_tokens` setting always wins.
- The `thinking-token-count-2026-05-13` beta header on a streamed request to a Claude model. While
  the model thinks, the API then sends its estimate of the thinking tokens about once a second, and
  the status bar shows it. If a server refuses the beta with HTTP 400, Umbra sends the request again
  without it and leaves it out for the rest of the session.
- Cache markers on the request. See [The prompt cache](#the-prompt-cache).
- A `bash` description that says how a call relates to the turn, when the finish setting is `reply`.
  It tells the model that each call is one step of the turn, that a reply with no tool call ends the
  turn, and that words in a request such as "then stop" are instructions and not text to write into a
  file. Other providers get the one line description `Execute a bash command`. With that line,
  Claude Haiku 5.5 wrote the words of a request that tell it when to stop into the file the request
  named.
- Tools without `strict: true`. On Claude Haiku 5.5, strict mode added about 400 ms before the first
  streamed event of every request. A call whose arguments do not match the schema gets the format
  error reply, which happened once in about 4,500 requests.
- No finish check message. `requirement_check` is `auto`, which is `off` for this provider.
- No `thinking` field. Current Claude models think adaptively when it is left out, and `effort` sets
  how much. The system prompt for a Claude model leaves out the paragraph that asks a local model to
  keep its thinking short.
- No `temperature` unless you set one. Current Claude models reject any value other than the
  default.
- `output_config.effort` when an effort level is set. See [Thinking effort](effort.md).
- Each assistant reply goes back exactly as the API returned it, thinking blocks included, because
  current models reject a changed thinking block.

## Other providers

**OpenAI.** `umbra -m openai/gpt-5 "..."` reads `OPENAI_API_KEY`. Umbra knows GPT-5, GPT-4.1, GPT-4o
and o3 by label and context window. It has no price for any OpenAI model, so the cost shows 0 until
you set `input_cost_per_mtok` and `output_cost_per_mtok`. See [Cost and usage](cost.md).

**OpenRouter.** `umbra -m openrouter/anthropic/claude-sonnet-5-5 "..."` reads `OPENROUTER_API_KEY`.
OpenRouter takes the effort level as `reasoning.effort`. See [Thinking effort](effort.md).

**Ollama and llama.cpp.** The `ollama` and `local` providers need no key. See
[Local models](local-models.md).

**Another OpenAI compatible server.** Add a provider with `kind = "openai"` and its `base_url`, as
in the example above. Use `extra_body` for any option the server reads that Umbra has no setting for.

## Provider settings

Set these under `[providers.<name>]`, or with `umbra config set providers.<name>.<setting> <value>`.
The settings for a server on your machine, such as the reasoning budget and the reply limit, are in
[Local models](local-models.md#settings-for-a-local-server).

| Setting | Meaning |
|---|---|
| `kind` | `anthropic`, `openai` or `replay` |
| `base_url` | The API's base URL |
| `api_key_env` | The environment variable that holds the key |
| `api_key` | The key itself. Prefer `api_key_env`, so the key is not stored in a file |
| `auth` | Anthropic only: `auto`, `api_key` or `claude_code` |
| `headers` | Extra request headers |
| `max_tokens` | The most tokens one reply may have. The default for each provider is in [Default reply length](#default-reply-length) |
| `temperature` | Only sent when set |
| `effort` | Anthropic only: `low`, `medium`, `high`, `xhigh` or `max`. The top level `effort` setting, `--effort` and `/effort` override it. See [Thinking effort](effort.md) |
| `input_cost_per_mtok`, `output_cost_per_mtok` | Dollars per million tokens. Both must be set. See [Cost and usage](cost.md#set-a-price) |
| `extra_body` | Fields added to every request body |
| `max_retries` | Retries after the first attempt. The default is 9. See [Retries](#retries) |
| `stream` | Stream replies. The default is true. See [Streaming and Ctrl+C](#streaming-and-ctrlc) |
| `context_window` | The model's context window in tokens. Only providers of the `openai` kind read it. See [Local models](local-models.md#the-context-window) |
| `replay_file` | Replay only: the script file |

### Default reply length

| Provider | Default `max_tokens` |
|---|---|
| `anthropic` | The model's largest output (128,000 for the four models in Umbra's list) when the request streams, and 16,000 otherwise |
| `openai` kind, server on your machine | 16,000, because llama.cpp's own default of 8,192 can be used up by thinking alone |
| `openai` kind, any other server | None. The server decides |

## Testing a provider

In the `/config` modal, every provider has a Test button. It runs three steps on a worker thread and
shows one line for each:

1. Credentials: which credential was found (an API key from the config, an environment variable, or
   the Claude Code login and when it expires). The value is never shown. A token sent to a host
   other than `api.anthropic.com` names that host.
2. Reachability: for an `openai` kind server, `GET <base_url>/models` with the HTTP status, the time
   taken and the number of models listed. For llama.cpp, `GET /props` is also tried and shows the
   loaded model and the context size. For an Anthropic provider whose `base_url` is another host,
   `GET <base_url>` with no credential, which passes when the host answers with any status. An
   Anthropic provider on `api.anthropic.com` skips this step.
3. Completion: a one message "Say hello." request to the provider's model, with the time taken and
   the first 60 characters of the reply, or the HTTP status and the first line of the error.

`umbra setup` runs the same three steps before it saves a model. `umbra setup --check-only -m
<model>` runs them and saves nothing, so checking a model does not change the default. Without a
credential, `umbra setup` stops before the steps and exits with 1:

```text
$ umbra setup --check-only -m openai/gpt-5
Umbra cannot use openai/gpt-5 yet: no API key for provider 'openai': set OPENAI_API_KEY or api_key in ~/.umbra/config.toml
```

When the model answers, the three steps print:

```text
$ umbra setup --check-only -m llama/qwen3.6-27b
Testing llama/qwen3.6-27b...
  [ok]     credentials: no key needed for a local server
  [ok]     reachability: HTTP 200 in 4 ms, 1 models; llama.cpp: qwen3.6-27b.gguf, context 32768
  [ok]     completion: answered in 0.0 s: Hello.
```

When a step fails, the line starts with `[failed]` and the exit status is 1. `umbra setup` then
prints `Not saved: <model> did not pass the test, so the default model is unchanged. Pass --no-test
to save it without the test.` `--check-only` and `--no-test` cannot be used together, and
`--check-only` needs `-m`.

## Streaming and Ctrl+C

Every request runs on a worker thread, and Umbra checks for Ctrl+C every 100 ms while it waits, so
an interrupt never waits for the model to finish.

Servers of the `openai` kind are streamed by default (`"stream": true` with
`"stream_options": {"include_usage": true}`). Umbra joins the chunks, tool call deltas included, into
the same reply a whole response would have given, so the trajectory looks the same either way. When
you press Ctrl+C, Umbra drops the stream, which closes the connection at the next chunk, and
llama.cpp and NInfer stop generating. Without streaming, the server would keep generating the
abandoned reply, and a server with one slot would make the next request wait for it. Set
`stream = false` for a server that rejects `stream` or `stream_options`.

Anthropic requests are streamed too. Umbra joins the Messages API events (`message_start`,
`content_block_start`, the text, thinking, signature and tool input deltas, `message_delta`) into the
reply the API sends without streaming. A reply is used only after `message_stop`. An `error` event
in the middle of a stream, such as `overloaded_error`, and a stream that ends before `message_stop`
are retried like any other failed request, and the part of the reply that arrived is dropped. A
request that gets no reply at all, as when the other end closed an idle connection that was kept
open, is sent again at once on a new connection, without the retry delay. On Ctrl+C Umbra drops the
stream, which closes the connection. With `stream = false` the request waits for the whole reply.
On Ctrl+C the API finishes the abandoned reply, up to `max_tokens`, and its cost is not added to the
run's total. Set `stream = false` for a proxy in front of Anthropic that cannot pass an event stream
through.

Each call's `timing` in the trajectory (`extra.timing` on the assistant message) has `total_ms` and
`first_token_ms`, the time to the first text, thinking, signature or tool input. For Anthropic it
also has `first_event_ms`, the time to the first delta of any kind, which is usually a thinking token
estimate. A server's own `timings` object, which shows its prompt cache, stays in
`extra.response.timings`.

## Retries

A call that fails with HTTP 408, 409, 429 or 5xx, or never reaches the server, is retried. The waits
are 4, 8, 16 and 32 seconds, then 60 seconds for each retry after that. `max_retries` sets how many
retries follow the first attempt, and the default is 9, so a call is tried up to 10 times. These are
mini-swe-agent's numbers. `UMBRA_RETRY_BASE_MS` changes the first wait, which is 4,000
milliseconds. Each retry prints one line on stderr:

```text
$ umbra -m busy/m "say hello"
❯ say hello
umbra: model call failed (HTTP 503 from 127.0.0.1: {"error":"overloaded"}), retrying in 4.0s
umbra: model call failed (HTTP 503 from 127.0.0.1: {"error":"overloaded"}), retrying in 8.0s

✖ Stopped: model call failed: HTTP 503 from 127.0.0.1: {"error":"overloaded"}
```

That run used a provider named `busy` that points at a server answering HTTP 503 to every request, with
`max_retries = 2`. Ctrl+C during a wait stops the retries. Authentication errors, bad
requests and unknown models fail at once. A run whose model call still fails ends with the exit
status `ModelError`. [Common questions and troubleshooting](troubleshooting.md) explains a server
that is not reachable and a missing credential.

A request can also be too long for the model. Umbra treats an HTTP 400 or 413 whose text contains
one of these phrases as a context length error, and does not retry it: `prompt is too long`,
`context length`, `context_length_exceeded`, `maximum context`, `exceeds the available context size`,
`too many tokens` or `context window`. When compaction is on, Umbra summarizes the session once and
sends the request again. See [Long sessions and compaction](compaction.md). A local server that
words this error in another way is not recognized, and the call fails as an ordinary HTTP 400.

Each request has a time limit for the whole call, from sending the request to the last byte of the
reply. The limit is 600 seconds for the `anthropic` kind and 1,800 seconds for the `openai` kind. A
call that passes the limit fails as a network error and is retried.

## The prompt cache

Anthropic keeps the start of a request in a cache for a short time, and a request that begins with
the same text reads that part from the cache at a lower price than new input. Umbra marks up to four
places in each request to the `anthropic` provider with `cache_control: {"type": "ephemeral"}`.
This is the one description of the markers.

| Marker | Where it goes | Why |
|---|---|---|
| 1 | The end of the system text that is the same in every session | A session started in another folder reads the tools and the fixed instructions from the cache. The working directory and the other lines that differ between sessions (the `<system_information>` part of the system prompt and what follows it) go in a system block after this marker |
| 2 | The task message while nothing has been masked. When compaction has kept a first part of the history, the end of that part instead | The text up to the task survives a compaction that rewrites later messages |
| 3 | The user message that holds the newest masked output, once compaction has masked one | A later mask pass changes only newer outputs, so the request after it reads the masked part from the cache. On the request where a mask pass moved this point, the old point keeps its marker too, because the API looks for an earlier cache entry only 20 blocks back from a marker |
| 4 | The newest message, when it is a user message | The next request reads everything before its new part |

The system text gets its marker only when the other markers leave room, so a request never has
more than four. Assistant messages are never marked, because thinking blocks go back exactly as
received. Compaction is described in [Long sessions and compaction](compaction.md), and a mask
pass is the step that replaces an old command output with a short note.

This is the start of a real request to a Claude model, with the long texts cut. The system text has
the first marker, and the only message is both the task and the newest message, so it has one:

```json
{
  "model": "claude-haiku-5-5",
  "max_tokens": 128000,
  "stream": true,
  "output_config": { "effort": "high" },
  "system": [
    { "type": "text", "text": "You are Umbra, a coding ...", "cache_control": { "type": "ephemeral" } },
    { "type": "text", "text": "<system_information> Win..." }
  ],
  "messages": [
    { "role": "user", "content": [ { "type": "text", "text": "say hello", "cache_control": { "type": "ephemeral" } } ] }
  ]
}
```

Each later call reads the previous call's tokens from the cache. A reply reports them as cache read
tokens and cache write tokens, and [Cost and usage](cost.md) shows what they cost.

Servers of the `openai` kind get no cache markers. A server that caches the start of a prompt does
so on its own, and reports the cached part as `cached_tokens`, which Umbra counts as cache read
tokens. For a local model, Umbra sends the reasoning of earlier replies back unchanged so that the
history matches what the server generated. See [Local models](local-models.md#reasoning-and-the-prompt-cache).

## Related pages

- [Local models](local-models.md): llama.cpp, Ollama and other servers on your machine, the context window, the reasoning budget and the reply limit.
- [Thinking effort](effort.md): `/effort`, `--effort` and what each level sends.
- [Cost and usage](cost.md): the price table, what the status bar shows and the weekly usage.
- [Images](images.md): how an image reaches each provider.
- [Repository and building](repository.md): replay scripts.
