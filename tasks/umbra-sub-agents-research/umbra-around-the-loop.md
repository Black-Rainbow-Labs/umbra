# Sub agents in Umbra: everything around the agent loop

Scope: everything except `agent_service.rs` itself. Read only. All paths are under
`~/Documents/dev/umbra` and are written relative to it. Line numbers are from the
checkout at commit `f285690` (Umbra 1.4.0). Nothing was built and no test was run. One existing debug
binary (`target/debug/umbra`, 1.4.0, built Dec 7) was run once with `umbra prompt` to measure the
rendered system prompt.

Statements marked **(unverified)** come from outside this repository (Anthropic cache behavior,
llama.cpp slot behavior, the ACP schema). They need a test against the real service before the design
relies on them.

---------------------------------------------------------------------------------------------------

## 0. The facts most likely to constrain the design

1. **A provider is a `Box<dyn Provider>` with `&mut self` methods and cannot be shared.** The trait is
   `pub trait Provider: Send` (`src/services/providers/mod.rs:119`). `AnthropicProvider` holds
   `std::cell::Cell` fields (`anthropic.rs:42,44`), so it is not `Sync`. A child needs its own provider
   from `create_provider(&config, spec)` (`providers/mod.rs:160`). The parent's provider is owned by the
   parent `Agent` (`AgentParts.provider`) and is borrowed `&mut` while the parent runs a tool.
2. **The Anthropic cache prefix starts with the tools array, then the system blocks, then the messages.**
   A fork child gets a cache read only if its `tools` array and system text are byte identical to the
   parent's. The parent builds `tools` in `Agent::rebuild_tools` (`agent_service.rs:279-301`), and that
   list depends on memory being on (`recall`, `remember`), the edit tool, deferral state and the
   provider kind (the `bash` description is different for `anthropic` with `finish = reply`). A child
   with memory off, or with the agent tool removed to stop recursion, would send a different `tools`
   array and miss the whole cache. The child must be given the parent's `Vec<ToolSpec>` as it is, and
   the recursion guard must live in the code that executes the call, not in the tool list.
3. **A copied message list must end in a valid state.** The parent's last assistant message contains the
   `tool_use` of the agent tool. Anthropic refuses a `tool_use` with no `tool_result` after it
   (`session_service.rs:164` says so). The fork copy needs a `tool` message for every tool call of that
   assistant message (including parallel calls in the same reply). `repair_history`
   (`session_service.rs:167`) already writes "not run" results for missing ones and can be reused.
4. **The messages must be copied whole, including `extra`.** The OpenAI path rebuilds the request bytes
   from `extra.response` (reasoning text, `usage` for the reasoning floor, `timings`), the Anthropic
   path from `extra.anthropic_content`, and compaction from `extra.masked`, `extra.raw_output` and
   `extra.kept_first_end`. A message list cut down to role and content produces different request
   bytes.
5. **Per process global state that a second `Agent` in the same process touches.** `Agent::run` calls
   `control_service::open` (`agent_service.rs:636`), `Agent::close` calls `control_service::close()`,
   `environment.close()` and `mcp.close()` (`agent_service.rs:828-842`), `work_clock::start/stop`, the
   `screen` transcript and status bar (`show_status`), `live::take_requests` (`agent_service.rs:350`),
   `control_service::take_requests` (`agent_service.rs:365`) and `interrupt::take`. A child that calls
   `Agent::run` or `Agent::close` as they are would close the parent's control folder, MCP servers and
   clock. The child can use `run_turn` (`agent_service.rs:795`, `pub`) and skip `run` and `close`.
6. **`AgentEvents` handlers are per run objects with per reply state.** `TerminalEvents.runs` is cleared
   by `reply()` (`terminal_events.rs:52`) and `AcpEvents.calls` is replaced by `reply()`
   (`acp/events.rs:198`). A child must have its own events object, not the parent's.
7. **`ModelStats` is also written to the journal as numbered deltas.** Adding a field to `ModelStats`
   without editing `stats_line` and `apply_stats_line` (`journal_repository.rs:186,203`) loses that field
   on resume. `ModelStats` has no cache write field (`models/trajectory.rs:15-26`), only
   `cache_read_tokens` and `reasoning_tokens`.
8. **The replay provider restarts its script for each new instance** (`providers/replay.rs:47`, `next: 0`)
   and ignores `usage` and `cost` in script entries (`scripted_response`, `replay.rs:137-150`). A child
   built from the same `replay/<file>` string reads the script from reply 1 again.
9. **Existing documentation says there are no sub agents and nine hook events.** Pages to update in the
   same commit: `docs/feature-comparison.md:40,62`, `docs/product-overview.md:88`, and the "nine"
   counts at `docs/architecture.md:436`, `docs/glossary.md:129`, `docs/hooks.md:14,174`,
   `docs/feature-comparison.md:41`. The documentation test does not check any of these counts.

---------------------------------------------------------------------------------------------------

## 1. The provider interface

### 1.1 The trait and the types it uses

`src/services/providers/mod.rs:118-155`:

```rust
/// One model behind one API.
pub trait Provider: Send {
    fn complete(&mut self, messages: &[Message], tools: &[ToolSpec]) -> Result<ModelResponse, ProviderError>;
    fn model_name(&self) -> &str;
    fn describe(&self) -> Value;
    fn context_window(&mut self) -> Option<u64> { None }
    fn set_reply_kind(&mut self, kind: ReplyKind) { let _ = kind; }
    fn set_files_changed(&mut self, changed: bool) { let _ = changed; }
    fn reply_limited(&self) -> bool { false }
}
```

(Doc comments left out. `complete` is synchronous and blocks the calling thread until the whole reply
has arrived, streamed or not. There is no streaming callback; a streamed reply is joined inside the
provider and returned whole.)

`providers/mod.rs:24-29`:

```rust
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}
```

`providers/mod.rs:33-40`:

```rust
pub struct ProviderError {
    pub message: String,
    pub retryable: bool,
    pub context_overflow: bool,   // the server refused the request as longer than the window
    pub interrupted: bool,        // the person pressed Ctrl+C
}
```

`providers/mod.rs:103-116` `ReplyKind` is `Normal`, `ResendAfterCut`, `Summary`, `AfterCheck`. The agent sets
it before each call through `set_reply_kind` (`agent_service.rs:1217`). Only the openai kind and replay
act on it. `set_files_changed` (`agent_service.rs:1218`) feeds `reasoning_budget_after_change`.

`providers/mod.rs:160-174` builds a provider from the merged config:

```rust
pub fn create_provider(config: &UmbraConfig, model_spec: &str) -> Result<Box<dyn Provider>> {
    let resolved = resolve_model(config, model_spec);
    let (provider_name, model) = split_model_spec(&resolved)?;
    let provider_config = config.providers.get(provider_name).ok_or_else(|| ...)?;
    let provider_config = &effort::with_effort(provider_config, model, &config.effort);
    match provider_config.kind.as_str() {
        "anthropic" => Ok(Box::new(anthropic::AnthropicProvider::new(provider_config.clone(), model)?)),
        "openai" => { openai::check_reasoning_budget(provider_name, provider_config)?; Ok(Box::new(openai::OpenAiProvider::new(provider_config.clone(), model))) }
        "replay" => Ok(Box::new(replay::ReplayProvider::new(provider_config, model)?)),
        other => bail!(...),
    }
}
```

`resolve_model` (`providers/mod.rs:197`) turns a `[models.<name>]` name into `provider/model`.
`check_credentials(config, spec)` (`mod.rs:180`) checks a model can be used without making a request.
`Agent::side_provider` (`agent_service.rs:463-467`) is the existing pattern for "another provider with
a changed config":

```rust
fn side_provider(&self) -> Result<Box<dyn Provider>> {
    let mut config = self.parts.config.clone();
    config.effort.clear();
    super::providers::create_provider(&config, &config.model)
}
```

### 1.2 Request and response types

`src/models/model_response.rs:9-34`:

```rust
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_write_tokens: u64,
    /// The part of `output_tokens` the model spent reasoning, when the server reports it.
    #[serde(default)]
    pub reasoning_tokens: u64,
}

pub struct ModelResponse {
    pub content: String,
    pub tool_calls: Vec<ToolCall>,
    pub finish_reason: String,
    pub usage: Usage,
    pub cost: f64,
    pub raw: Value,          // the provider's raw JSON, kept for the trajectory
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub timing: Value,       // total_ms, first_token_ms, first_event_ms
}
```

How each provider fills `Usage`:

| Field | Anthropic (`anthropic.rs:544-`, `parse_response`) | OpenAI kind (`openai.rs:575-589`) |
|---|---|---|
| `input_tokens` | `usage.input_tokens` (the part not read from the cache) | `usage.prompt_tokens` minus `cached` |
| `output_tokens` | `usage.output_tokens` | `usage.completion_tokens` |
| `cache_read_tokens` | `usage.cache_read_input_tokens` | `usage.prompt_tokens_details.cached_tokens` |
| `cache_write_tokens` | `usage.cache_creation_input_tokens` | always 0 |
| `reasoning_tokens` | always 0 (`reasoning_tokens: 0`) | `usage.completion_tokens_details.reasoning_tokens` |

The request type is the neutral message list, `src/models/message.rs:10-42`:

```rust
pub enum Role { System, User, Assistant, Tool, Exit }          // lowercase in JSON
pub struct ToolCall { pub id: String, pub name: String, pub arguments: Value }
pub struct Message {
    pub role: Role,
    pub content: String,
    pub tool_calls: Vec<ToolCall>,
    pub tool_call_id: Option<String>,
    pub images: Vec<ImageData>,
    /// `extra` holds data for the trajectory file only.
    pub extra: Value,
}
```

Each provider converts the list on every call. There is no request object.

### 1.3 How a call is made cancellable

- `src/utils/interrupt.rs`. A process wide `PENDING: AtomicBool` set by Ctrl+C (`on_press`, line 76),
  and a per thread flag set with `set_thread_flag(flag: Arc<AtomicBool>)` (line 30). `is_pending()`
  (line 87) is `PENDING || thread_flag(false)`. `take()` (line 93) clears both. The ACP server gives each
  session thread its own flag (`acp/session.rs:76`); `session/cancel` sets it.
- `src/utils/http.rs:86-98` `wait_for` polls `interrupt::is_pending()` every 100 ms (`interrupt::POLL`)
  on the calling thread. The HTTP request itself runs on a spawned worker thread
  (`post_json_interruptible`, line 107; `post_stream`, line 149). On Ctrl+C the call returns
  `RequestError::Interrupted`, which the provider maps to `ProviderError::interrupted()`
  (`mod.rs:70`, `from_request` line 87). A streamed request is closed by dropping the `EventStream`
  ("Dropping it makes the worker stop at the next line it reads, which closes the connection, so a
  server stops generating", `http.rs:131`). A non streamed request is abandoned and "keeps going until
  the server answers".
- `with_retries` (`mod.rs:260`) sleeps with `interrupt::sleep`, which also returns early on a pending
  interrupt. Retry waits are 4, 8, 16, 32, then 60 seconds; `UMBRA_RETRY_BASE_MS` changes the base.
  `retry_count` defaults to 9 retries (`mod.rs:281`).
- Consequence for a child. A child run on the same thread as the parent is cancelled by exactly the
  flags that cancel the parent (global and the thread local one). A child on another thread would need
  `interrupt::set_thread_flag` with the parent's flag, and the global `PENDING` would be taken by
  whichever thread calls `take()` first.

### 1.4 Can one provider value be used from two threads?

No, for three reasons.
1. `complete(&mut self, ...)` needs exclusive access. `Provider: Send` only, not `Sync`.
2. `AnthropicProvider` (`anthropic.rs:36-45`):

   ```rust
   pub struct AnthropicProvider {
       config: ProviderConfig,
       model: String,
       credential: Credential,
       agent: ureq::Agent,
       token_count_refused: std::cell::Cell<bool>,
       masked_end: std::cell::Cell<Option<usize>>,
   }
   ```

   Both `Cell`s are mutable state that changes request contents: `masked_end` remembers the previous
   masked end and decides which message gets a breakpoint (`breakpoint_messages`, line 92), and
   `token_count_refused` removes a beta header for the rest of the session.
3. `OpenAiProvider` (`openai.rs:19-32`) holds `kind: ReplyKind`, `limited`, `limit_dropped`, `changed`,
   which the agent changes between calls (`set_reply_kind`, `set_files_changed`) and which change the
   request body (`max_tokens`, `enable_thinking`, reasoning budget). `limit_dropped` is a one way latch
   for the whole session.

What is shared safely: `ureq::Agent` is cloned into each worker thread (`http.rs:108,150`); each
`create_provider` call builds its own agent (`http_agent(600)` for Anthropic, `http_agent(1800)` for the
openai kind), so a child has its own connection pool. `ProviderConfig` is `Clone`.

Credentials: `AnthropicProvider::new` calls `anthropic_credential(&config)` (`anthropic.rs:52`), which
reads the API key or the Claude Code login each time a provider is built. A child built per tool call
repeats that read.

### 1.5 A per session copy of provider settings, for effort

`src/services/providers/effort.rs:49-56`:

```rust
pub fn with_effort(provider: &ProviderConfig, model: &str, effort: &str) -> ProviderConfig {
    let mut config = provider.clone();
    let (profile, level) = sent_level(provider, model, effort);
    if let Some(level) = level {
        apply(&mut config, profile.wire, level);
    }
    config
}
```

`create_provider` calls it with `config.effort` (`mod.rs:164`). `apply` (`effort.rs:62-89`) writes the
level into the field the model's maker reads, by `EffortWire`:

| Wire | Field written |
|---|---|
| `OutputConfig` (Claude) | `config.effort = Some(level)`, sent as `output_config: {effort}` (`anthropic.rs:79-81`) |
| `ReasoningEffort` | `extra_body.reasoning_effort` |
| `ReasoningOrThinkingOff` | `extra_body.thinking` (+ `reasoning_effort`) |
| `ThinkingSwitch` | `extra_body.thinking` |
| `LocalThinking` | `config.thinking = on/off`, `config.reasoning_budget`, clears `reasoning_budget_after_change` |
| `QwenCloud` | `extra_body.enable_thinking`, `thinking_budget` |
| `OpenRouter` | `extra_body.reasoning` |
| `Ignored` | nothing |

So a child with a different model and effort is built by cloning the `UmbraConfig`, setting
`config.effort` and passing another `model_spec`:
`create_provider(&child_config, "anthropic/claude-haiku-5-5")`. `profile_for_spec` (`effort.rs:15`)
and `shown_level` (`effort.rs:25`) answer "what level does this model take" for validation of an
agent definition's `model` and `effort` fields. A level the model does not take is fitted to the
nearest lower level (`models/effort.rs`, `fit`).

The effort setting does not change the message bytes of the Anthropic request (it is `output_config`)
nor the tools or system text. Whether it keeps the cache is **(unverified)**; test it. On a local
server the `LocalThinking` wire sets `chat_template_kwargs.enable_thinking`
(`openai.rs:87-92`), which can change how a Qwen template renders the prompt **(unverified)**.

---------------------------------------------------------------------------------------------------

## 2. Anthropic prompt cache markers

### 2.1 What a request looks like

`anthropic.rs:59-84` `request_body`:

```rust
let marked = self.breakpoint_messages(messages);
// Four breakpoints at most: the newest message, the marked messages, and the system text
// when there is room. Once the kept first part is marked, its entry holds the system text.
let system_mark = marked.len() + 1 < 4;
let mut body = json!({
    "model": self.model,
    "max_tokens": self.max_tokens(),
    "system": self.system_blocks(messages, system_mark),
    "messages": with_message_breakpoints(convert_messages(messages), &marked),
});
...
if !tools.is_empty() { body["tools"] = Value::Array(tools.iter().map(tool_definition).collect()); }
if let Some(temperature) = self.config.temperature { body["temperature"] = json!(temperature); }
if let Some(effort) = &self.config.effort { body["output_config"] = json!({ "effort": effort }); }
apply_extra_body(&mut body, &self.config);
```

Tools carry no `cache_control` of their own. Anthropic's cache covers tools, then system, then messages
in that order **(unverified outside the repository comments)**, so a marker on the system text also
covers the tools before it.

### 2.2 The four markers and where each position comes from

| Marker | Function (file:line) | Position rule |
|---|---|---|
| 1 | `system_blocks`, `anthropic.rs:135-155` | The system message is split at `\n<system_information>` by `split_session_lines` (`anthropic.rs:370`, the marker string is `SESSION_LINES_START` at line 364). The text before it is the first system block and gets `cache_control` when `mark` is true and the message has a session part. The session part (working folder, instructions, skills, MCP instructions, deferred tool names) is a second block with no marker. With no `<system_information>`, the last block gets the marker. With a Claude Code login a first block `CLAUDE_CODE_IDENTITY` is added. |
| 2 | `breakpoint_messages`, `anthropic.rs:92-110`, via `kept_first_message` (line 403) and `convert_messages_first_user` (line 419) | The kept first part's last converted user message when compaction marked one (message `extra.kept_first_end == true`, `compaction_service.rs:190`); otherwise, while nothing is masked, the first user message (the task). |
| 3 | `breakpoint_messages` using `masked_prefix_end` (line 430) | The converted user message that holds the newest masked output (a message whose `extra.masked` is true), or the user message before it when that message also holds an unmasked output. Only once compaction has masked something. |
| 3b | `breakpoint_messages`, lines 101-105 | `previous` (the end remembered in the `masked_end` Cell from the last request) is also marked when it is below the new end. This is the "20 blocks back" provision. |
| 4 | `with_message_breakpoints`, `anthropic.rs:385-400` | The last block of the newest converted message, only when that message has role `user`. |

`with_message_breakpoints` (verbatim body):

```rust
let last = list.len().checked_sub(1);
for index in marked.iter().copied().chain(last) {
    let Some(message) = list.get_mut(index) else { continue };
    if message["role"] != "user" { continue; }
    if let Some(block) = message["content"].as_array_mut().and_then(|blocks| blocks.last_mut()) {
        block["cache_control"] = json!({ "type": "ephemeral" });
    }
}
```

The "converted index" is the index after `convert_messages` (`anthropic.rs:464`) has joined consecutive
messages of the same role (a `tool` message becomes a `user` message with a `tool_result` block; several
tool results of one reply become one user message). Assistant messages are never marked, because
thinking blocks are sent back exactly as received (`assistant_blocks`, `anthropic.rs:516`, uses
`extra.anthropic_content`).

The cap of four is kept by `system_mark = marked.len() + 1 < 4`: marked (kept, previous, end: up to 3)
plus the newest message is 4, so the system marker is dropped then.

### 2.3 The documentation table (`docs/providers.md:415-460`)

| Marker | Where it goes | Why |
|---|---|---|
| 1 | The end of the system text that is the same in every session | A session started in another folder reads the tools and the fixed instructions from the cache. The working directory and the other lines that differ between sessions (the `<system_information>` part of the system prompt and what follows it) go in a system block after this marker |
| 2 | The task message while nothing has been masked. When compaction has kept a first part of the history, the end of that part instead | The text up to the task survives a compaction that rewrites later messages |
| 3 | The user message that holds the newest masked output, once compaction has masked one | A later mask pass changes only newer outputs, so the request after it reads the masked part from the cache. On the request where a mask pass moved this point, the old point keeps its marker too, because the API looks for an earlier cache entry only 20 blocks back from a marker |
| 4 | The newest message, when it is a user message | The next request reads everything before its new part |

Servers of the `openai` kind get no markers (`docs/providers.md:456`).

### 2.4 The fork case: what a request that shares the first N messages would read

Setup. The parent's last request R_p sent tools T, system S, messages m_0..m_k, with markers at
S (1), the task or kept first end (2), the masked end(s) (3), and the newest user message u_k (4). The
parent's model then replied with an assistant message A holding the agent tool call. The child's first
request R_c sends the same T and S, the same copied messages m_0..m_k, A, and a new user message
`[tool_result for the agent call, child task text]`.

R_c marks: system (1) if room, task or kept first end (2), masked end(s) (3), and the new last user
message (4). It does not mark u_k, because u_k is not the newest message and not a masked end.

What reads from the cache, by the repository's own description of the lookback rule (`anthropic.rs:87-90`
and the table row for marker 3 above: "the API looks for an earlier cache entry only 20 blocks back from
a marker"):

| Shared part | Cache read in R_c? | Reason |
|---|---|---|
| T + S, up to marker 1 | Yes, if T and S are byte identical | Entry written by R_p's marker 1 (or covered by its later markers) |
| Messages up to marker 2 (task or kept first end) | Yes | Marked again in R_c |
| Messages up to the masked end | Yes, when R_c marks the same end | Same rule |
| Messages from there up to u_k | Yes when u_k is within 20 blocks before R_c's marker 4 | R_p wrote an entry at u_k. R_c's marker 4 is after A and the new user message, which are 2 to a few blocks later. The lookup from marker 4 walks back and finds the entry at u_k. |
| A (assistant with the agent tool call) and the new user message | No: written new | R_p never marked A; they are new input |

So in the usual fork (copy the whole parent history at the moment of the call) everything the parent
had already sent is a cache read, and the child pays cache write only for A, the tool result and the
child task. This depends on:

1. T identical (point 2 of section 0) and S identical (copy `Role::System` message verbatim; do not
   re-render).
2. The 20 block lookback. If the copy stops N messages before the parent's newest user message, the
   distance from R_c's marker 4 back to the nearest parent entry can pass 20 blocks. A tool heavy
   history has 2 blocks per step (tool_use plus tool_result), so 10 steps is about 20 blocks. Then only
   the markers 1 to 3 positions hit. An N that ends at a position the parent also marked (its newest
   user message at some earlier request) hits.
3. The cache lifetime. The repository does not state how long Anthropic keeps an ephemeral entry (docs
   say "for a short time", `docs/providers.md:417`). A child that takes longer than the lifetime
   refreshes nothing for the parent's entries, and the parent's next request may miss **(unverified
   lifetime; the parent's request after the child still reads whatever entry R_c wrote or refreshed,
   since R_c's markers cover the shared prefix)**.
4. R_c starts with `masked_end = None` (new provider), so it marks the masked end but not a `previous`
   one. The parent's own state is untouched because the child has its own provider.
5. After the child returns, the parent's next request is R_p' = R_p messages + A + a user message with
   the tool result (the child's final text). R_p' shares everything up to A with the child's request,
   but the child's later requests (its own assistant and tool messages) are not in R_p'. R_p' reads the
   cache up to u_k and what R_c wrote through A and its new user message does not match R_p' (the
   child task text is different from the tool result text), so A is written again at R_p'.

A fresh child (not a fork) shares only T and the fixed system block with the parent if its tools and
fixed system text are identical. A fresh child with a different task list in `tools` or different
instructions text shares nothing.

---------------------------------------------------------------------------------------------------

## 3. OpenAI compatible and local servers

### 3.1 The request body (`openai.rs:69-98`)

```rust
let mut body = json!({ "model": self.model, "messages": convert_messages_floor(messages, self.config.send_reasoning.unwrap_or(true), self.kept_reasoning(messages), self.config.reasoning_floor_tokens.and(self.config.reasoning_floor_elide_chars)) });
if self.streaming() {
    body["stream"] = json!(true);
    body["stream_options"] = json!({ "include_usage": true });
}
if !tools.is_empty() { body["tools"] = ... { "type": "function", "function": { "name", "description", "parameters": input_schema } } }
if let Some(max_tokens) = self.reply_max_tokens() { body["max_tokens"] = json!(max_tokens); }
if let Some(temperature) = self.config.temperature { body["temperature"] = json!(temperature); }
if self.config.preserve_thinking.unwrap_or_else(|| is_local_url(&self.config.base_url)) {
    body["chat_template_kwargs"] = json!({ "preserve_thinking": true });
}
if let Some(enable) = thinking_for(self.config.thinking.as_deref(), messages).or_else(|| (self.resend_without_thinking() || self.kind == ReplyKind::AfterCheck).then_some(false)) {
    ... body["chat_template_kwargs"]["enable_thinking"] = json!(enable);
}
if let Some((field, budget)) = self.reasoning_budget(&body) { body[field] = json!(budget); }
apply_extra_body(&mut body, &self.config);
```

URL is `{base_url}/chat/completions` (`openai.rs:168`). The `Authorization: Bearer` header is added when an
API key exists (`headers`, line 155). No cache markers, no `cache_prompt`, no `id_slot`.

### 3.2 Fields added for a server on this machine

`is_local_url` (`openai.rs:351`) is true for URLs containing `://localhost`, `://127.0.0.1`, `://[::1]`,
`://0.0.0.0`. For such a server:

| Field | Where | Value |
|---|---|---|
| `max_tokens` | `reply_max_tokens`, `openai.rs:119`, `LOCAL_MAX_TOKENS` at line 338 | 16000 when `max_tokens` is not set (llama.cpp's own default is 8192 and a thinking model can spend it all on reasoning) |
| `chat_template_kwargs.preserve_thinking` | line 84 | `true` unless `preserve_thinking = false` |
| `chat_template_kwargs.enable_thinking` | lines 87-92 | only when `thinking` is `on`, `off` or `first`, or on the resend or after check kinds |
| `thinking_budget` (or `reasoning_budget_field`) | `reasoning_budget`, line 105 | only when `reasoning_budget` is set; never on `ReplyKind::Summary`, never with thinking off |
| `stream`, `stream_options.include_usage` | lines 71-74 | every streamed request, local or not |

### 3.3 How the response is read

- `cached_tokens`: `openai.rs:580`
  `let cached = usage["prompt_tokens_details"]["cached_tokens"].as_u64().unwrap_or(0);` then
  `input_tokens = prompt_tokens - cached` and `cache_read_tokens = cached`.
- `reasoning_tokens`: `usage["completion_tokens_details"]["reasoning_tokens"]`.
- `timings`: the stream assembler keeps the llama.cpp or NInfer `timings` object from the last chunk
  (`StreamAssembler.timings`, `openai.rs:622`; `push_chunk` line 667) and writes it into the raw reply
  (`finish`, lines 739-741: `raw["timings"] = self.timings`). Nothing in the agent reads `timings`. It
  stays in `extra.response.timings` and the journal codec stores it compactly
  (`journal_codec.rs:13-18,214`). The `call_timing` function (`openai.rs:228`) records only `total_ms` and
  `first_token_ms` ("is not copied here, because the copy added about 300 bytes to every step").
- The context window (`openai.rs:278-295`), in this order: `context_window` provider setting; the table
  `known_context_window` (`utils/tokens.rs:31`, `[1m]` suffix is 1,000,000, `claude-` 200,000, `gpt-5`
  400,000, and so on); for a local URL `GET {base_url minus /v1}/props` and read `n_ctx` or
  `default_generation_settings.n_ctx` (`window_from_props`, line 369); then `GET {base_url}/models` and
  `max_model_len`, `context_length`, `context_window` or `meta.n_ctx_train` (`window_from_models`,
  line 377). The compaction code then falls back to 128,000.
- Slots and server state: **Umbra reads nothing else from the server.** `grep` for `slot`, `cache_prompt`,
  `id_slot`, `parallel` in `src/services/providers`, `src/utils/http.rs` and `docs/local-models.md`
  returns no use of them. It does not read `/slots`, does not read the number of parallel slots
  (`--parallel`), and does not set `cache_prompt` or `id_slot` in the body. Whether a llama.cpp server
  with more than one slot would route a child's request to the slot that holds the parent's prompt
  cache is **(unverified)**. Umbra can observe the outcome per call as `cache_read_tokens`
  (`cached_tokens`) and `extra.response.timings.cache_n`.

### 3.4 The reasoning floor and prefix stability

Settings, `models/config.rs:432-448` (`ProviderConfig`): `reasoning_floor_tokens` (default 2,000 from
`DEFAULT_REASONING_FLOOR_TOKENS`, `openai.rs:385`; 0 sends every reply's reasoning),
`reasoning_floor_share` (default 0.15), `reasoning_floor_keep` (default 2),
`reasoning_floor_elide_chars`, and `reasoning_history`.

`kept_reasoning` (`openai.rs:48-64`) builds a list of `(reasoning_tokens, prompt_tokens)` per assistant
message from `extra.response.usage` (`reply_usage`, line 394), calls `reasoning_floor` and returns how many
of the last assistant replies keep their reasoning.

```rust
pub fn reasoning_floor(replies: &[(u64, u64)], tokens: u64, share: f64, keep: usize) -> usize {
    let mut floor = 0;
    for request in 1..=replies.len() {
        let upto = request.saturating_sub(keep);
        if upto <= floor { continue; }
        let dropped: u64 = replies[floor..upto].iter().map(|(reasoning, _)| reasoning).sum();
        let last_prompt = replies[request - 1].1 as f64;
        if dropped >= tokens && dropped as f64 >= share * last_prompt { floor = upto; }
    }
    floor
}
```

The doc comment says "Only numbers known before each request are used, so every earlier request is
rebuilt exactly as it was sent" (`openai.rs:399-403`). `convert_messages_floor` (`openai.rs:447-479`)
does the rewrite: for an assistant reply before the floor, `send_reasoning` is false so
`convert_message` (line 543) omits the `reasoning_content` or `reasoning` field, and with `elide` set,
`with_short_calls` (line 485) cuts every tool call argument string longer than `elide` characters to its
first line (at most 200 characters) plus `[N more characters of this earlier call are left out of the
history]`. Tool images are moved after the last tool result of a step (`TOOL_IMAGES_TEXT`, line 389).
Tool call arguments are always sent as JSON text (`tool_call_json`, line 564), so the byte form of
arguments depends on `serde_json` compact output of `call.arguments`.

Prefix stability rules for a child that copies the parent's messages:

1. The floor is a pure function of the message list and the settings. The child, given the same
   messages with `extra.response.usage` intact and the same provider settings, rebuilds the parent's
   earlier requests byte for byte. Dropping `extra` changes both the reasoning text sent
   (`Message::reasoning()` reads `extra.response.choices[0].message.reasoning_content`) and the floor.
2. The floor moves in batches, so the bytes between two moves share a prefix. A move changes every
   assistant message before the new floor and so breaks the server's cache from the first message that
   changes. In the child's continuation the floor can move at a different request than in the parent's
   continuation, since the child's replies add reasoning tokens. A fork child that does many steps can
   trigger a move that the parent would only trigger later; the parent is not affected (its next request
   has its own history).
3. Provider settings must match: `send_reasoning`, `reasoning_floor_*`, `preserve_thinking`, `thinking`
   and `extra_body`. A child built with `with_effort` for a different effort level changes `thinking`,
   `reasoning_budget` and clears `reasoning_budget_after_change` (`effort.rs:72-76`), and
   `chat_template_kwargs.enable_thinking` is a rendering input for Qwen style templates.
4. `docs/local-models.md:222-249` is the user level description: "Umbra sends that text back with the
   assistant message, byte for byte and under the same field name, so the server renders the history
   exactly as it generated it and its prompt cache matches the whole conversation."

---------------------------------------------------------------------------------------------------

## 4. Prompt templates

### 4.1 Which templates apply

`prompt_service.rs:43-63` `Templates::resolve(config, format, finish)`:

- `system`: `system.jinja` always (a custom `templates.system` overrides).
- `instance` (the first user message): `instance_reply.jinja` (the text is exactly `{{task}}`, 8 bytes)
  when `finish = reply` (the default), else `instance_tools.jinja` (tool mode, 3,492 bytes) or
  `instance_text.jinja` (text mode, 2,760 bytes).
- `observation`, `format_error`, `compact_summary`, `compact_resume` are separate files.

`prompt_service.rs:70-76` renders with strict undefined behavior:

```rust
pub fn render(template: &str, vars: &Value) -> Result<String>
```

`Agent::render_prompts` (`agent_service.rs:617-620`):

```rust
pub fn render_prompts(&self, task: &str) -> Result<(String, String)> {
    let vars = self.template_vars(task);
    Ok((render(&self.templates.system, &vars)?, render(&self.templates.instance, &vars)?))
}
```

`template_vars` (`agent_service.rs:1997-2019`) starts from `AgentParts.vars` (built in
`run_service.rs:~739`: platform, environment, context and config values, plus `unattended`,
`provider_kind`) and adds `task`, `n_model_calls`, `model_cost`, `elapsed_seconds`, `action_format`,
`finish`, `edit_tool`, `requirement_check`, `batch_commands`, `windows_temp_note`, `test_failure_note`,
`scratch_folder` (only with `scratch_folder = true`, default false), `mcp_tools`, `deferred_tools`.

Variables of the system prompt (`docs/templates.md:76-100`, `prompt_service.rs:99-102` `platform_vars`):
`system`, `release`, `version`, `machine`, `node`, `cwd`, `timeout`, `environment_kind`, `output_limit`,
`shell`, `umbra_bin`, `persistent_shell`, `image`, `instructions[]{path,source,scope,content}`,
`skills[]{name,description,path,source}`, `mcp_instructions[]{name,instructions}`, `mcp_tools[]`,
`deferred_tools[]`, `model_name`, `provider_kind`, `unattended`, counters, and the settings above.
`context_vars` (`context_service.rs:68-72`) builds `instructions` and `skills` and cuts a skill
description at 1,024 characters (`MAX_SKILL_DESCRIPTION`, line 18).

There is no date or time in the system prompt, no user name and no git state. `release` and `version`
render as empty strings, so the line reads `Darwin   aarch64`.

### 4.2 Sections of the system prompt, in order (`src/templates/system.jinja`)

Default case, `finish = reply`, tool mode, local environment. Measured by running
`target/debug/umbra prompt --no-mcp "fix the bug"` (Umbra 1.4.0, macOS, no instruction files, no skills,
persistent shell, edit tool on): **3,737 characters** for the whole system prompt.

| # | Section | Template lines | Rendered chars | Varies between sessions |
|---|---|---|---|---|
| 1 | Intro: "You are Umbra, a coding agent. ..." | 2 | 170 | no |
| 2 | `# How to work` | 4-21 | 1,089 | text depends on `unattended` + `provider_kind == "anthropic"` (unclear request line) and on provider kind (the "Keep your thinking short" paragraph is left out for anthropic) |
| 3 | `# Ending your turn` | 23-30 | 466 | `requirement_check == "prompt"` adds one line |
| 4 | `# Commands` | 32-69 | 908 | `persistent_shell`, `output_limit >= 20000` (anthropic default 20,000), `edit_tool`, `batch_commands`, `test_failure_note`, `scratch_folder` (a per session path), `system` (Windows and Darwin lines) |
| 5 | `# How to run a command` (text mode only) | 70-95 | about 850 template chars | with `mcp_tools` |
| 6 | `# Umbra's own command line` | 96-106 | 880 | contains the absolute path of the running binary (`umbra_bin`), different per install |
| 7 | `<system_information>` | 108-112 | 224 | working folder (`cwd`), `system`, `machine`, `shell`. The Anthropic provider splits the prompt here (`split_session_lines`, `anthropic.rs:370`) |
| 8 | `<instructions>` | 146-156 | template wrapper 418 chars, plus each file's content | instruction files found for the folder |
| 9 | `<skills>` | 157-166 | wrapper 464 chars, plus one entry per skill | skills found |
| 10 | `<mcp_server_instructions>` | 167-176 | wrapper 210 chars, plus text | MCP servers started |
| 11 | `<deferred_tools>` | 177-185 | wrapper 671 chars, plus one name per line | MCP tool deferral |

With `finish = submit` the intro and sections 2 to 6 are replaced by lines 113-145 ("You are a helpful
assistant that can interact with a computer", 1,272 template chars) and the user message is
`instance_tools.jinja` (3,492 chars) or `instance_text.jinja`.

For this repository (`umbra prompt --cwd <repo> --no-source claude`), instruction files raised the
system prompt to 7,315 characters, so instruction files added about 3,600 characters (the repository's
`AGENTS.md` and what it imports).

What is the same in every session and what is not, for the Anthropic split: sections 1 to 6 are the
"fixed" first block (cache marker 1), except the binary path in section 6 and any session path in
section 4. Sections 7 to 11 are the second block (no marker).

### 4.3 The paragraphs that tell the model how to work (verbatim)

`system.jinja:4-21` (rendered form for an interactive Anthropic or local run; the bracketed words
mark template branches):

```
# How to work

Match the work to the message. Decide what the user wants before you run anything.
- A greeting, thanks or small talk: reply briefly in plain text. Do not run commands.
- A question you can answer from what you already know, or from the conversation so far: answer it directly.
- A question about this project's code: read the code it is about first, then answer. Read what the question needs, not the whole repository.
- A request to change something: do all of it. Read the relevant code, make the change, run the build or tests that check it, fix what fails, and then report.
- An unclear request: ask one short question instead of guessing.
  [with unattended and provider_kind == "anthropic":] - An unclear request: nobody can answer a question in this run. Choose the most reasonable reading, do the work, and say in your final reply which reading you chose.

[non anthropic only:] Keep your thinking short. For a routine step, such as reading a file, running a test or making a change you have already worked out, decide in a sentence or two and run it. Think longer only when a result surprises you or a decision is hard to undo.

Do only what was asked. Do not start work nobody asked for, and do not commit, push or delete files unless the user asks you to. Follow the conventions of the code you change.
```

`system.jinja:23-30`:

```
# Ending your turn

A reply that runs no command ends your turn. The user reads it and then sends their next message, and the conversation continues from there. So:
- While you are working, every reply runs at least one command. Do not stop to describe a plan you could carry out.
- When you are finished, or need the user, reply in plain text without running a command. Say what you did and what you found, briefly. Do not repeat output the user has already seen.
[requirement_check == "prompt":] - Before your final reply, read the request again. For each requirement it states, ... run a command that checks it, and fix what fails. Never change a test's expected value to match your code.
```

`system.jinja:32-69` (`# Commands`), the lines about exploring, editing and verifying:

```
- Commands that wait for input, open an editor or a pager, or never exit will time out. Pass the flags that make a command run without asking.
- Read long files a part at a time, for example `sed -n '1,120p' file`. Search with `grep -rn` or `rg`.          [output_limit >= 20000: "Read a file whole with `cat` when it is under about N lines. ..."]
- Create a file with a heredoc (`cat <<'EOF' > file`). Change an existing file with the edit tool: copy old_text exactly from the file.   [no edit tool: "... edit one with a short script or `sed`."]
- Change only the bytes the request asks you to change. Keep each file's line endings (LF or CRLF), encoding and byte order mark, including on the lines you add.
- Before a script changes many files in place, copy the originals to a backup folder, so a mistake in the script can be undone by running it again on the copies.
```

Also, for Claude with `finish = reply`, the `bash` tool description itself carries turn rules
(`claude_bash_description`, `agent_service.rs:2207-2210`):

```
Runs one bash command in the working directory and returns its output and return code. {shell} A command that waits for input or never exits is stopped at the timeout. Each call is one step of your turn. When the request is done, or the user says to stop or wait at some point, reply with no tool call: that ends the turn. Words in a request that tell you how to work or when to end your turn, such as "then stop", "then wait for me" or "nothing else", are instructions to you: do not write them into a file unless the user marks them as content, for example with quotes.
```

What a child's instructions must not contradict:

1. A reply with no tool call ends the turn, and that reply is the final output. A child's instruction
   must say the same ("your final reply with no tool call is returned to the caller") and must not ask
   for a submit command.
2. "Do not commit, push or delete files unless the user asks you to." A child asked to explore must not
   be told to commit.
3. "Do only what was asked" and "A request to change something: do all of it ... run the build or tests
   that check it". A child told to "only report" has to say so explicitly, since the base prompt tells it
   to carry changes through.
4. "An unclear request: ask one short question instead of guessing." A child has nobody to ask. The
   template already has the branch for this: `unattended` true plus `provider_kind == "anthropic"` gives
   "nobody can answer a question in this run. Choose the most reasonable reading, do the work, and say in
   your final reply which reading you chose." The `unattended` flag is set in `run_service.rs:739`
   from `Interaction.unattended`. The branch is present only for the anthropic kind. A child on a local
   model would still be told to ask.
5. The finish check and the requirement check (`finish_check`, `requirement_check`) add messages when a
   turn that changed files ends. A read only child never triggers them.

### 4.4 Other templates a child uses

`compact_summary.jinja` (1,221 chars) and `compact_resume.jinja` (351 chars) are used by the child's own
compaction. `observation_tools.jinja` (1,704) renders every tool result (`{"returncode", "output"...}`
JSON text). `format_error_reply.jinja` (657). `hook_denied.jinja`, `hook_feedback.jinja`, `hook_stop.jinja`
are not replaceable by config (`docs/templates.md:62-70`).

---------------------------------------------------------------------------------------------------

## 5. Sessions on disk

### 5.1 Files

| File | Written by | Holds |
|---|---|---|
| `~/.umbra/trajectories/<id>.traj.journal.jsonl` | `JournalWriter` (`journal_repository.rs:84`) | The journal: the record read by resume and export |
| `~/.umbra/trajectories/<id>.traj.json` | `save_trajectory` (`trajectory_repository.rs:26`) | The trajectory JSON, only with `-o` or the `output` setting, or `umbra export` |
| `~/.umbra/sessions/<id>.json` | `save_index` (`session_repository.rs:45`), from `Agent::write_index` (`agent_service.rs:2041`) | `SessionIndexEntry`. Listed by `umbra sessions`, read by the memory indexer |

`journal_path(trajectory)` is `trajectory.with_extension("journal.jsonl")` (`journal_repository.rs:66`).
Session ids are the start time in ms, reserved by creating the empty index file
(`new_session_id`, `session_repository.rs:22`).

### 5.2 The journal record types

From the module comment, `journal_repository.rs:7-18` (each line is a JSON object with a `t` field):

```
- `start`: the format, Umbra's version and the run's config. Always the first line.
- `msg`: one message appended to the history.
- `a` and `r` (format 2): an assistant reply or a tool result with the parts that repeat other parts left out, listed in `o`. See `journal_codec`.
- `truncate`: the history was cut back to `len` messages; later `msg` lines follow from there. A compaction that rewrites earlier messages is a truncate followed by the rewritten messages.
- `info`: the parts of the trajectory's `info` block that changed since the last `info` line.
- `s` (format 2): the change in `model_stats` since it was last written, as integer differences in `n` (calls, input, output, cache read and reasoning tokens, compactions) and the new total cost in `c` when it changed.
```

Format constant: `pub const JOURNAL_FORMAT: &str = "umbra-journal-2";`, readable formats
`["umbra-journal-1", JOURNAL_FORMAT]` (lines 38-40). The reader (`read_journal`, lines 307-340) matches on
`record["t"]` and ends with `_ => {}`, so **a line with an unknown `t` is skipped by this reader without
error**. `appended_messages` (line 274, used by memory) reads only `msg`, `a` and `r`. Old binaries
reading a newer journal with an extra record type skip it the same way, but the file's `format` string
check refuses a format they do not know.

The writer (`JournalWriter::write(&mut self, info: &TrajectoryInfo, messages: &[Message])`, line 107)
keeps `written: Vec<u64>` (a hash of each message already written), writes the lines for messages after
the longest equal prefix, a `truncate` line when an earlier message changed, and `info`/`s` lines
(`changed_info`, line 134). The info parts it tracks are fixed by `info_parts`
(`journal_repository.rs:216-222`): `model_stats`, `exit_status`, `submission`, `compactions`, `session`
and `memory` when not null.

`Agent::save` (`agent_service.rs:2028-2037`) calls `self.journal.write(&info, &self.messages)` and
`write_index` at most every `INDEX_REFRESH`. `save` runs after every step in `run_turn`
(`agent_service.rs:802`), at turn end (`end_turn`, 814), at `run` start (635) and end (663), after
Ctrl+C (`interrupted`, 1121), before an update (942) and around memory (2148, 2165). **It is not called
between the model's reply and the execution of its tool calls**, so while a tool call runs (including a
child run) the journal holds the parent only up to the end of the previous step. The parent's assistant
message that carries the agent tool call is written after the step ends.

### 5.3 The message shapes in the journal and trajectory

`Message` (section 1.2) is written as is. An assistant message has `extra`:
`actions`, `response` (raw reply), `cost`, `usage`, `finish_reason`, `timestamp`, `timing` and for
Anthropic `anthropic_content` (`assistant_message`, `agent_service.rs:2236-2249`). A tool result has
`extra.raw_output`, `returncode`, `exception_info`, `timestamp`, `started_at`, `duration_ms`, and when
present `output_file`, `blocked_path`, `cwd`, `changed`, `hooks`, `masked`, `masked_images`
(`push_observations`, `agent_service.rs:1939-1951`). A user message made from the person's text has
`extra.user_text`. The memory block, when placed in its own message, has `extra.memory_block`.

`TrajectoryInfo` (`models/trajectory.rs:31-44`):

```rust
#[serde(default)]
pub struct TrajectoryInfo {
    pub model_stats: ModelStats,
    pub config: Value,
    pub umbra_version: String,
    pub exit_status: String,
    pub submission: String,
    /// Every compaction in the session, oldest first.
    pub compactions: Vec<CompactionRecord>,
    /// What the session needs to be found and resumed.
    pub session: SessionInfo,
    /// What memory did in this session, when memory is on.
    #[serde(skip_serializing_if = "Value::is_null")]
    pub memory: Value,
}
```

`ModelStats` (`models/trajectory.rs:15-26`): `instance_cost`, `api_calls`, `input_tokens`,
`output_tokens`, `compactions`, `cache_read_tokens`, `reasoning_tokens`. `info.model_stats` and
`info.compactions` live in `TrajectoryInfo`, which `Agent::trajectory_info` (`agent_service.rs:2077`)
builds from `self.stats` and `self.compaction.records`.

`SessionInfo` (`models/session.rs:9-37`): `id`, `cwd`, `model`, `task`, `started_at`, `resumes:
Vec<ResumeRecord>`, `title`, `summary`, `mcp_off`, `work_seconds`, `started_inside`, `plan`.
`ResumeRecord` (`session.rs:42-51`): `at`, `model`, `messages_before`, `forked_from`.
`SessionIndexEntry` (`session.rs:57-84`) has `id`, `trajectory`, `journal`, `cwd`, `model`, `task`,
`started_at`, `updated_at`, `exit_status`, `api_calls`, `cost`, `messages`, `title`, `summary`, `mcp_off`,
`work_seconds`, `started_inside`.

### 5.4 How compaction is recorded so a resume sends the compacted history

`CompactionRecord` (`models/compaction.rs:32-48`): `kind` (`Mask` or `Summary`), `reason` (`Threshold`,
`Overflow`, `Manual`), `step`, `tokens_before`, `tokens_after`, `window`, `masked_message_indexes`,
`removed_messages: Vec<Message>`, `summary`, `cost`. Pushed to `self.compaction.records`
(`agent_service.rs:1350, 1400`) and written as the `compactions` info part.

The in-memory `self.messages` is rewritten by compaction (a mask pass changes `content` and sets
`extra.masked`; a summary pass replaces the middle). Because `JournalWriter::write` compares message
hashes with `self.written`, a changed earlier message becomes `{"t":"truncate","len":same}` followed by
all later messages written again. `load_journal` replays `truncate` and `msg` lines, so the loaded list
is exactly the rewritten list. That is the whole mechanism: there is no separate "compacted history"
record; the rewritten messages are the history, and the removed text stays in `info.compactions[*].
removed_messages` and in earlier `msg` lines before the `truncate`. Memory's `appended_messages` reads
those earlier lines too ("including the messages a later `truncate` line removed",
`journal_repository.rs:268`).

### 5.5 `--resume`, `--fork` and `--at`

- `load_resumed(path)` (`session_service.rs:138-153`): `load_session_record` (journal if
  `journal_is_newest`, else the trajectory JSON), pops trailing `Role::Exit` messages, requires a
  system message, calls `repair_history` and returns `ResumedSession { messages, stats, compactions,
  session, trajectory_path, repaired }`.
- `repair_history(messages: &mut Vec<Message>) -> usize` (line 167): for each assistant message with
  tool calls, adds a tool message `NOT_RUN_SESSION_ENDED` ("This action was not run: the session ended
  before it finished.", `extra.repaired = true`) for every call id with no result.
- `Agent::open_resumed` (`agent_service.rs:735-753`) sets `messages`, `stats`, `compaction.records`,
  `baseline` and restores loaded deferred tools. It continues the same journal with `continue_journal`
  (`journal_repository.rs:230`) only when the trajectory path is the same (not a fork).
- `run_service::session_for_run` (`run_service.rs:661-686`): with `--fork`, `record.forked_from =
  session.id`, a new id from `new_session_id()`, a new trajectory path; the new journal is written whole
  by a fresh `JournalWriter` (first write truncates and starts the file).
- `branch_at(resumed, keep)` (`session_service.rs:195`): `resumed.messages.truncate(keep.max(1))` then
  `repair_history`. `--at n` counts messages of the main list with the system message first. **Any record
  stored inside the main message list shifts these indexes.**

### 5.6 Storing a child's messages with the least change

Option A. **Records in the parent's journal that are not part of the parent's message list.**
Add a new record kind, for example `{"t":"sub","id":"...","parent_call":"<tool_call_id>","m":<message>}`.
- Old readers and `appended_messages` ignore unknown `t` (the `_ => {}` arm at
  `journal_repository.rs:329`; `appended_messages` skips non `msg`/`a`/`r`), so resume, `--fork`, `--at`,
  `umbra export` and the memory indexer keep working unchanged. Memory does not store the child text.
- Changes needed: a `JournalWriter` method that appends such lines (the existing `write` is a diff
  against one message list), a reader that collects them, a place in the output for them (a new
  `info.sub_agents` field is the smallest: `TrajectoryInfo` is `#[serde(default)]`, and `info_parts` must
  list it, `journal_repository.rs:216`).
- Weakness: `save()` is not called during a tool call, so lines for the child would be written by the
  child's own save hook inside the tool call; a crash mid child keeps what was written. The parent's
  tool call has no result in the journal until the step ends, so `repair_history` gives it "not run" on
  resume and the child's records stay as an orphan.

Option B. **A second journal file linked to the parent.**
`journal_path()` on a child trajectory path such as `~/.umbra/trajectories/<id>.agent-<n>.traj.json`
gives `<id>.agent-<n>.traj.journal.jsonl`. The `Agent` already owns a `JournalWriter` built from
`AgentParts.trajectory_path` (`agent_service.rs:265`), so a child `Agent` writes its own journal with no
change to the journal code, and a crash loses only the unfinished step. The parent's tool result message
carries the link in `extra`, for example `extra.sub_agent = {id, journal, status, cost, api_calls}`.
- Side effects to switch off: `Agent::save` calls `write_index`, which writes
  `~/.umbra/sessions/<childid>.json`. `umbra sessions` lists every index entry (`sessions_in`,
  `list_sessions`; `started_inside` is not filtered there) and the memory indexer
  (`index_service.rs:68`) skips entries only when `started_inside` is non empty. A child index entry would
  appear in `umbra sessions` unless the child skips `write_index`. `forget` rewrites files in
  `~/.umbra/trajectories` (`memory/mod.rs:61` `saved_session_dirs`), which would include child journals.
- `umbra export <id>` writes only the parent (`session_service.rs:55`).

Option C. **Child messages inside `extra` of the parent's tool result message.** Smallest code change
(no writer change), but it is one `r` record of the whole child history at the end of the call, it is
re-hashed and rewritten if the parent's history is rewritten by compaction (a mask pass changes the
parent's earlier `tool` messages), it is sent to nobody (providers read `content`, not `extra`), and it
counts toward `extra.raw_output`-sized journal lines. The Anthropic builder reads `extra` keys
`anthropic_content`, `masked`, `raw_output`, `kept_first_end` only, so a new `extra.sub_agent` key has
no effect on request bytes.

How `umbra export` and `ui/rebuild.rs` would show a child:
- `export_command` (`session_service.rs:55`) loads the session record and calls `save_trajectory`; the
  JSON has `info`, `messages`, `trajectory_format`. A child shows only if it is in `info` (new field),
  in message `extra`, or the exported JSON names the linked file.
- `ui::rebuild::rebuild` (`ui/rebuild.rs:19`) turns each assistant message into a `Reply` block and a
  `CommandRun` per saved action (`extra.actions`), fills results from the next tool messages in order
  (`finish_next`, line 72) and shows the agent tool call as one run (`RunKind::Mcp` with server `umbra`).
  Nothing in `rebuild` reads a child. To draw nested runs after a resume, `rebuild` has to read the link
  (option B) or the records (option A) and attach them to that run.

---------------------------------------------------------------------------------------------------

## 6. Events and the three front ends

### 6.1 The trait (`src/services/agent_events.rs:8-50`, verbatim)

```rust
pub trait AgentEvents {
    fn reply(&mut self, _content: &str, _actions: &[Action]) {}
    fn action_started(&mut self, _index: usize, _action: &Action) {}
    fn action_finished(&mut self, _index: usize, _action: &Action, _observation: &Observation) {}
    fn action_not_run(&mut self, _index: usize, _action: &Action, _reason: &str) {}
    fn notice(&mut self, _label: &str, _text: &str) {}
    fn usage(&mut self, _used: u64, _window: u64, _cost: f64) {}
    fn confirm(&mut self, _actions: &[Action]) -> Option<Decision> { None }
}
pub struct NoEvents;
impl AgentEvents for NoEvents {}
```

Not `Send`, no `Sync`. Called on the thread that runs the agent. `AgentParts.events: Box<dyn AgentEvents>`.
Call sites in `agent_service.rs`: `reply` 1054 and 1499, `notice` 1457, `usage` 1464 (`report_usage`),
`action_started` 1771 and 1986, `action_finished` 1774, 1799, 1989, `action_not_run` 1921.

The action model (`models/action.rs:11-23`):

```rust
pub enum Action {
    Bash { command: String, tool_call_id: Option<String>, timeout: Option<u64> },
    Mcp { server: String, tool: String, arguments: Value, tool_call_id: Option<String> },
}
```

Built in tools (`tool_search`, `edit`, `recall`, `remember`) are `Action::Mcp` with
`server == BUILTIN_SERVER` (`"umbra"`, `tool_search_service.rs:17`). An agent tool as a built in tool
would be `Action::Mcp { server: "umbra", tool: "agent", .. }`, with qualified name
`mcp__umbra__agent`. Existing hooks on `pre_tool_use` and `post_tool_use` and the confirm prompt would
treat it like any MCP tool with no new code.

### 6.2 How each front end handles `action_started` and `action_finished`

| Front end | Handler | `action_started` | `action_finished` |
|---|---|---|---|
| Fullscreen view | `TerminalEvents` (`terminal_events.rs:48-105`) | `screen::with_transcript(|t| t.add_run(CommandRun::running(run_kind(action))))`; remembers `(group id, position)` in `runs[index]` | finds the run by `runs[index]` and calls `finish_run(run, observation)`: `state = Done`, `output`, `exit_code = Some(returncode)`, `error` from `exception_info`, `duration` |
| Inline view and quiet mode | `NoEvents`. The agent prints through free functions in `interaction_service.rs`, called directly from `agent_service.rs`: `show_assistant` (line 319) prints the reply text then `show_action` per action (line 371: `→ {server}.{tool} {args clipped to 200}` in magenta for MCP, `$ command` for bash); `show_observation` (line 388) prints the output under `⎿`, first 10 lines when not verbose, and `exit N` in red. Both return at once when `is_quiet()`. `show_assistant` skips actions when the fullscreen screen is active (line 323). |
| ACP | `AcpEvents` (`acp/events.rs:196-261`) | sends `session/update` `tool_call_update` with `toolCallId` and `status: "in_progress"` | sends `tool_call_update` built by `tool_result` (`acp/content.rs:187`): `status` `completed` or `failed`, `content` with the output in a fenced block, `rawOutput {output, returncode, exception_info}` |

The ACP `reply()` (line 198) sends `agent_message_chunk` for the text and a `tool_call` update (status
`pending`, `kind`, `title`, `rawInput`) per action, using the model's tool call id as `toolCallId` or
`umbra_{reply}_{index}` when none (`tool_call_id`, `acp/content.rs:214`).

Note for a child: `events.reply` for a child's replies would reset `TerminalEvents.runs`
(`terminal_events.rs:52`) and replace `AcpEvents.calls` (`acp/events.rs:203`) if the same object were
used. The ACP object also owns the permission flow (`confirm`, line 239) and `SessionShared.always`.

### 6.3 The block types and how a group of commands is drawn and expanded

`src/ui/block.rs:66-79`:

```rust
pub enum Block {
    Header,
    UserPrompt { marker: String, text: String },
    Reply { markdown: String },
    CommandGroup(CommandGroup),
    Notice { tone: Tone, marker: String, text: String },
    Text(String),
}
pub struct CommandGroup { pub runs: Vec<CommandRun>, pub expanded: bool }
pub enum RunKind { Shell { command: String }, Mcp { server: String, tool: String, args: String } }
pub enum RunState { Pending, Running { since: Instant }, Done, NotRun { reason: String } }
pub struct CommandRun {
    pub kind: RunKind,
    pub state: RunState,
    pub output: String,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    pub duration: Option<Duration>,
    pub expanded: bool,
}
```

Drawing: `group_rows` (`block.rs:330`) returns a blank row, the header row (`group_title`, line 297, text
such as `Ran 3 shell commands and 1 MCP call, 1 failed · 0:12`, with the arrow `▸`/`▾`, a status icon
and the total time, target `Target::Group(id)`), and when `group.expanded` one row per run
(`run_row`, line 350, target `Target::Run(id, index)`), plus `run_details` (line 396) for a run whose
`expanded` is true. Clicking `Target::Group` toggles `expanded` (handled in `ui/view.rs`; the hit map is
built each frame from `Row.target`). `Transcript::add_run` (`ui/transcript.rs:53`) adds a run to the open
group (`open_group`) or starts a new group; any non group block closes the open group (`push`, line 35);
a reply with text closes it (`close_group`, line 46). `Block::is_live` (line 143) makes a group with a
running run non cacheable so the spinner and timer redraw (100 ms ticker, `docs/architecture.md:201`).

Resume: `ui/rebuild.rs` builds the same blocks from saved messages (section 5.6).

### 6.4 What it takes to draw a child's commands as a nested group under one row

Smallest change to `ui/block.rs`, `ui/transcript.rs`, `services/terminal_events.rs`:
1. `CommandRun` gets `children: Vec<CommandRun>` (or `Option<Box<CommandGroup>>`). `RunKind` gets a
   variant such as `Agent { name, task }` (or the existing `Mcp` row with `server == "umbra"` and
   `tool == "agent"` is detected in `run_row`).
2. `run_row` shows the summary on the child's row: child title, child counts, child time.
3. `run_details`, or a new branch in `group_rows`, draws the children's rows under the expanded run with
   a deeper indent. A new `Target::ChildRun(group, run, child)` for clicks, since `Target::Run(u64,
   usize)` addresses one level (`block.rs:22`).
4. `group_title` (line 297) counts `RunKind::Shell` and others; it needs to say what it does with a
   child's commands (counted in the parent's total or not).
5. A child's `TerminalEvents` object routes `action_started/finished` to `(group, run)` of the parent's
   agent tool run and adds children there, instead of `t.add_run` (`terminal_events.rs:63`). The group
   and run ids come from the parent's `runs[index]` map at the time the agent tool starts.
6. The child must not write replies to the transcript as `Block::Reply` between parent runs, since a
   non group block closes the open group (`transcript.rs:36`); the child's `reply()` text goes into the
   run's details or nowhere.
7. `show_assistant` (`interaction_service.rs:319`) prints reply text and `show_observation` prints output
   in inline mode, from the agent itself, so for inline mode a child either prints nothing or indented
   lines; that needs a quiet flag or an indent value on those free functions (they read the global
   `console::is_quiet()`).
8. `rebuild.rs` needs the same reading from saved state (section 5.6).

### 6.5 ACP: updates Umbra sends for a tool call, and nesting

Update kinds in the code (`grep sessionUpdate src`): `agent_message_chunk`, `agent_thought_chunk`,
`available_commands_update`, `config_option_update`, `current_mode_update`, `notice`,
`session_info_update`, `tool_call`, `tool_call_update`, `usage_update`, `user_message_chunk`.

For one tool call (`docs/acp.md:296-305`, `acp/content.rs:170-215`):

| When | Update |
|---|---|
| The model asks for a command | `tool_call`: `{"sessionUpdate":"tool_call","toolCallId":id,"title":first line (200 chars),"kind":"execute","status":"pending","rawInput":{"command":...},"content":[{"type":"content","content":{text with the fenced command}}],"locations":[{"path":cwd}]}` |
| The model asks for an MCP tool | the same with `title = "{server}.{tool}"`, `kind = "other"`, `rawInput = arguments` |
| Confirm mode | `session/request_permission` request, `toolCall` as above, options `allow`, `allow-always`, `reject` |
| Starts | `tool_call_update` with `status: "in_progress"` |
| Ends | `tool_call_update` with `status` `completed` or `failed`, `content`, `rawOutput` |
| Not run | `tool_call_update` with `status: "failed"` and the reason |

`usage_update` is `{"used","size","cost":{"amount","currency":"USD"}}` (`acp/events.rs:235`). The
`notice` update is a custom one that Umbra sends only to an editor that advertised `session.notices`
(`ClientShows`, `events.rs:62-66`), with `agent_thought_chunk` as the fallback.

Nesting: Umbra's code and `docs/acp.md` define no parent or nesting field for tool calls. From memory of
the ACP schema, a tool call has `toolCallId`, `title`, `kind`, `status`, `content`, `locations`,
`rawInput`, `rawOutput` and the `_meta` extension object, and no parent field **(unverified; check the
schema of protocol version 1, `PROTOCOL_VERSION` in `acp/mod.rs`)**. Two ways to show a child without
a protocol feature: send the child's commands as ordinary `tool_call` updates (flat, prefix the `title`
with the agent name) or put the child's commands into the parent agent tool call's `content` as text and
update the parent call with `tool_call_update` as they finish. The `_meta` key and a capability gated
custom update (as `notice` does) are the other routes.

---------------------------------------------------------------------------------------------------

## 7. Hooks

### 7.1 The event enum (`src/models/hook.rs:12-24`, verbatim)

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HookEvent {
    SessionStart,
    UserPromptSubmit,
    PreToolUse,
    PostToolUse,
    PreCompact,
    PostCompact,
    Stop,
    Notification,
    SessionEnd,
}
```

`pub const ALL: [HookEvent; 9]` (line 28), `key()` (line 31, snake case), `wire_name()` (line 47, Claude
Code spelling such as `PreToolUse`), `parse(name)` (line 63, accepts both).

### 7.2 Payloads

Every event gets (`HookRunner::input_line`, `services/hooks/mod.rs:288-305`) `hook_event_name`,
`hook_name`, `session_id`, `cwd`, `project_dir`, `transcript_path`, `run_mode`, `permission_mode`, `model`,
`umbra_version`, plus the event's own fields from the function in `services/hooks/events.rs`:

| Event | Own fields | `events.rs` function |
|---|---|---|
| `session_start` | `source`: `new`, `resume` (`clear` also passed) | `session_start` (line 80) |
| `user_prompt_submit` | `prompt` | `user_prompt_submit` (95) |
| `pre_tool_use` | `tool_name`, `tool_input`, `tool_call_id` | `pre_tool_use` (108) |
| `post_tool_use` | the same three plus `tool_response {output, returncode, duration_ms, changed_files, timed_out}` | `post_tool_use` (135) |
| `pre_compact`, `post_compact` | `trigger`: `auto`, `manual`, `overflow` | (158, 169) |
| `stop` | `stop_hook_active`, `blocks_so_far`, `changed_files`, `last_assistant_message` | `stop` (183) |
| `notification` | `message`, `kind` (`approval`, `turn_end`) | in `events.rs` |
| `session_end` | `reason`: `exit`, `interrupt`, `limit`, `error` | in `events.rs` |

`docs/hooks.md:172-193` has the events table (nine events) and `docs/hooks.md:425-470` the payload
tables.

The runner the agent holds is `AgentParts.hooks: HookRunner` (`agent_service.rs:141`); events take
`&mut self`, and persistent hooks keep one process per session (`HookRunner.persistent`,
`services/hooks/mod.rs:59`). `HookRunner::empty()` (line 81) is a runner with no hooks. The session id
in every payload is `HookSession.session_id`, so a child that reuses the parent's runner reports the
parent's session id for its tool calls.

The agent side calls are in `services/agent_hooks.rs`: `hooks_before_tools` (101), `hooks_after_tool`
(174), `stop_hooks_hold_turn` (216), `session_start_hooks` (265), `hooked_prompt` (286),
`prompt_hooks` (319), `pre_compact_hooks` (354), `post_compact_hooks` (371), `turn_end_hooks` (390),
`session_end_hooks` (400). Every one returns at once when the runner has no hook for its event.

### 7.3 Where a new event goes, and what the tests and docs require

For events such as `sub_agent_start` and `sub_agent_stop`:

1. `models/hook.rs`: the variant, `ALL` (the length 9 in its type must change), `key()`, `wire_name()`.
   `parse` and the `[hooks]` loader (`repositories/hook_repository.rs:48`, which names unknown events as
   a problem) use `ALL`, so no further edit there. The three other keys accepted in `[hooks]`
   (`enabled`, `max_stop_blocks`, `output_limit_chars`) are in the same function.
2. `services/hooks/events.rs`: one `impl HookRunner` function that builds the payload and combines the
   answers.
3. `services/agent_hooks.rs`: the calls at the start and end of the child run.
4. `services/hooks/cli_service.rs:147` `sample_input` is an exhaustive `match event`, so the compiler
   forces an entry (for `umbra hooks test`).
5. `services/hooks/protocol.rs:160-175` `set_decision` has a match with a catch all arm that warns
   ("which the {} event does not accept"); a new event that can block must be added to the arm at line
   169.
6. `docs/hooks.md` events table and payload table; the word "nine" at `docs/hooks.md:14,174`,
   `docs/architecture.md:436`, `docs/glossary.md:129`, `docs/feature-comparison.md:41`.
7. The settings schema has no per event keys (`settings_schema.rs:205-207` lists only `hooks.enabled`,
   `hooks.max_stop_blocks`, `hooks.output_limit_chars`), so no schema change.
8. `tests/documentation.rs` does not check hook events (it checks the index, links, anchors and style,
   section 11.4). `tests/hooks.rs` has golden hook input files per operating system
   (`tests/golden/hooks/requests-{linux,macos,windows}.jsonl`, regenerated with
   `UMBRA_UPDATE_GOLDEN=1`, `tests/hooks.rs:90-98`); adding fields to the base payload of every event
   would change them, adding an event does not.

Without new events, a child's tool calls already run `pre_tool_use` and `post_tool_use` hooks if the
child uses the parent's runner. The agent tool call itself in the parent runs them with `tool_name =
mcp__umbra__agent` (the matcher is a glob over tool names, `docs/hooks.md:254`).

---------------------------------------------------------------------------------------------------

## 8. Discovery of Markdown files with frontmatter

### 8.1 `DiscoveryContext` (`src/repositories/mod.rs:22-38`, verbatim)

```rust
pub struct DiscoveryContext {
    pub home: PathBuf,
    /// The folder Umbra runs commands in.
    pub cwd: PathBuf,
    /// The nearest folder above `cwd` that holds `.git`, or `cwd` itself.
    pub project_root: PathBuf,
    pub sources: SourcesConfig,
}
impl DiscoveryContext {
    pub fn project_folders(&self) -> Vec<PathBuf> { ... folders_from_root(&self.project_root, &self.cwd) }
}
```

Built by `discovery_context(config, cwd)` (`context_service.rs:32`). `SourcesConfig` (`models/config.rs:484`)
has a bool per tool: `umbra`, `claude`, `codex`, `gemini`, `opencode`, `cursor`, `copilot`, `windsurf`,
`cline`, `agents`, `vscode`, `claude_desktop`, all on by default. `--no-source a,b` turns them off
(`run_service.rs:~96`, `disable_sources`).

`load_run_context` (`context_service.rs:39-45`) returns `RunContext { instructions, skills, commands,
mcp_servers }`, each skipped when `<kind>.enabled` is false.

### 8.2 Folders searched

Skills (`skill_repository.rs:25-47`), the order of `roots`:
1. `skills.extra_paths` (source `umbra`, scope Project), `expand_tilde` applied.
2. Project roots (`project_roots`, line 51): for each folder from `cwd` up to the project root (the
   list is reversed so the nearest folder comes first), in each folder, in this order and each
   when its source is on: `.umbra/skills`, `.agents/skills`, `.claude/skills`, `.codex/skills`,
   `.gemini/skills`, `.opencode/skills`, `.opencode/skill`, `.github/skills`, `.windsurf/skills`,
   `.devin/skills`.
3. User roots (`user_roots`, line 80): `~/.umbra/skills`, `~/.agents/skills`, `~/.claude/skills`, the
   `skills` folder of every plugin in `~/.claude/plugins/installed_plugins.json`
   (`claude_plugin_skill_dirs`, line 104), `codex_home/skills`, `~/.gemini/skills`,
   `~/.config/opencode/skills` and `/skill`, `~/.copilot/skills`, `~/.config/devin/skills`.

Walk (`find_skill_files`, line 125): up to `MAX_SKILL_DEPTH = 3` levels, skipping hidden folders and
`node_modules`; a folder with `SKILL.md` is a skill and is not searched further.

Commands (`command_repository.rs:17-48`): only at the project root (no walk up from `cwd`), then home:
`.umbra/commands`, `.claude/commands`, `.gemini/commands`, `.opencode/command`, `.opencode/commands`,
`.github/prompts`, then `~/.umbra/commands`, `~/.claude/commands`, `codex_home/prompts`,
`~/.gemini/commands`, `~/.config/opencode/command` and `/commands`. Files `.md` and `.toml`, subfolders
become `a:b` names, depth below 3 (`collect_command_files`, line 55).

No `agents` folder (such as `.claude/agents`) is read today.

### 8.3 Frontmatter

`utils/frontmatter.rs`:

```rust
pub fn split_frontmatter(text: &str) -> (Value, String)      // line 9
pub fn string_field(frontmatter: &Value, key: &str) -> String // line 59
```

A file that does not start with `---` gives an empty object and the whole text. Frontmatter is parsed as
YAML (`serde_norway`); if that fails or is not a mapping, as `key: value` lines (values trimmed of
`"`), line 38-54. `string_field` returns a trimmed string, empty for null or missing, and the JSON text
for a non string value (a YAML list `tools: [a, b]` comes back as `["a","b"]` text; read the `Value`
directly for a list).

Fields read:

| File | Fields | Where |
|---|---|---|
| `SKILL.md` | `name` (falls back to the folder name), `description`, `when_to_use` (appended to the description after a space), `disable-model-invocation: true` (skill left out entirely). A skill with no description is left out. | `read_skill`, `skill_repository.rs:147-164` |
| command `.md` | `description`; the body is the prompt | `read_command`, `command_repository.rs:78` |
| command `.toml` | `description`, `prompt` | same |

Models: `Skill { name, description, path, source, scope }` and `SlashCommand { name, description, body,
path, source }` (`models/context.rs:29-47`). `Scope` is `User` or `Project`.

### 8.4 Conflicts

Skills: the first name found wins (`!skills.iter().any(|s| s.name == skill.name)`, line 40), and a file
already seen (by `canonical_key`) is skipped. Order in 8.2 means: extra paths, then nearer project
folders, then farther project folders, then user, with the source order inside each. A project skill
overrides a user skill of the same name. Commands: the first command with a name wins (line 39).
`expand_slash_command` (`context_service.rs:52`) checks commands first, then skills.

### 8.5 How skills are put in the system prompt (format and cost)

`context_vars` (`context_service.rs:68`) gives `skills[]{name, description(cut at 1,024 chars with ...),
path, source}`. The template (`system.jinja:157-166`):

```
<skills>
Skills are folders of instructions, scripts and reference files for particular kinds of tasks. When the task matches a skill's description, read that skill's SKILL.md before you start, with a command such as `cat "<path>"`, and follow it. Paths inside a SKILL.md are relative to the folder that holds it.

- {{ skill.name }}: {{ skill.description }}
  path: {{ skill.path }}
</skills>
```

Cost: a header of 464 characters once, then for each skill `len(name) + len(description) + len(path)` plus
about 14 characters of format. A description is at most 1,024 characters; skill paths are absolute. At
four characters per token (`utils/tokens.rs`, the estimate compaction uses) a skill with a 200
character description and a 90 character path is about 100 tokens. The list is in the second system
block for Anthropic (after `<system_information>`), so a change of the skills list does not break the
cache of the tools and the fixed block, but does break the cache of everything after it, which is all
the messages.

A sub agent type defined by a Markdown file would follow the same shape: a new `agent_repository.rs`
(roots such as `.umbra/agents`, `~/.umbra/agents`, optionally `.claude/agents`), `DiscoveryContext` and
`SourcesConfig` reused, `split_frontmatter` for fields (`name`, `description`, `model`, `effort`,
`tools`), the body as the agent's instructions, first name wins. A new `agents` config section would
have `enabled`, as `skills.enabled` has. The list of agent types for the model would go in the tool
description (the start of the cache prefix, so any change of the list changes every cache entry) or in
the session block of the system prompt (after `<system_information>`).

---------------------------------------------------------------------------------------------------

## 9. Memory

### 9.1 Where memory attaches to a session

Types: `MemorySession` (`services/memory/session.rs:33`) holds the config, the open store, project,
session id, parent session ids, `blocks_sent`, stats. Held by `Agent.memory: Option<MemorySession>`
(`agent_service.rs:212`).

| Point | Code | What happens |
|---|---|---|
| Open | `Agent::new`, `agent_service.rs:268` calls `memory_for_session` (line 2190) | `MemorySession::open(config, cwd, session_id)` (`session.rs:52`): returns None when `config.enabled` is false or the store cannot be opened; adds `parent_sessions` from `session.resumes[*].forked_from` |
| Index | `open_resumed` (line 745) `memory.index_session(id, journal, title, started_at)`; `index_before_compaction` (line 2144); `close_memory` (line 2171) | Reads the session's journal from the last stored offset into search windows (`index_service::index_journal`). On the first inject it also indexes other waiting sessions (`index_waiting_sessions`, `session.rs:87`, `index_pending` skips entries with `started_inside` set) |
| Inject block | `memory_block(typed)` (line 2092), called in `open_new_typed` (line 722) and `add_task_typed` (776); `push_user_with_block` (2106) | `block_for(typed, in_context)` (`session.rs:107`) searches and renders a block. It is appended to the user message text, or with `placement = "separate_message"` is its own user message with `extra.memory_block = true` (lines 2111-2113). Items already in the conversation are left out |
| Tools | `rebuild_tools` (line 293) adds `recall` and `remember` specs; `callable_tools` (line 586); `run_memory_tool` (2123) | Only when `self.memory` is Some and the tool is enabled in `memory_tool_specs` (`session.rs:325`) |
| Slash commands | `/remember`, `/forget` (`agent_service.rs:990-995`) | `memory.remember`, `memory.forget` |
| Extract pass | `close_memory` (line 2160-2177), called from `close()` (line 835) | When `config.extract == "on_close"`: `side_provider()`, `ReplyKind::Summary`, `memory.extract(provider, &self.messages)` (`session.rs:296`): `extract_service::extract` (one model call writing notes), then `mark_extracted`, then `extract_pending` for up to `CATCH_UP_PER_CLOSE` earlier sessions |
| Rule check | inside `extract_service`, `rule_check_service.rs` | One short model call for each new preference or convention note |
| Stats | `trajectory_info`, line 2086 | `info.memory = stats_json()` when memory is on |

### 9.2 The rule that a session started from another session's command gets no memory

`agent_service.rs:2190-2199`:

```rust
fn memory_for_session(config: &MemoryConfig, cwd: &Path, session: &SessionInfo) -> Option<MemorySession> {
    if !config.enabled { return None; }
    if !session.started_inside.is_empty() {
        eprintln!("umbra: memory is off for this session: session {} started it from a command", session.started_inside);
        return None;
    }
    MemorySession::open(config, cwd, &session.id)
}
```

Detection: `SessionInfo.started_inside` is set in `run_service::session_for_run` (`run_service.rs:664`) from
`control_service::outer_session_id()` (`control_service.rs:99`), which reads the environment variable
**`UMBRA_SESSION_ID`**. That variable is set only for commands the agent runs, by
`control_service::env_vars()` (`control_service.rs:104-112`), together with `UMBRA_CONTROL_DIR` and
`UMBRA_BIN`, and only while the process has a control folder (`CURRENT`, a process static;
`control_service::open(id)` at `agent_service.rs:636`). ACP sessions have no control folder, so commands in
an ACP session do not carry the variable (`docs/architecture.md:365`).

`docs/memory.md:46-52`: "A session that the agent of another session starts, by running `umbra` from a
command, has memory off and prints one line that says so. Memory never stores that session, because a
model wrote its messages."

The tests clear the three variables (`tests/common/mod.rs:100-103`: `UMBRA_SESSION_ID`,
`UMBRA_CONTROL_DIR`, `UMBRA_TELEMETRY`) and set `UMBRA_MEMORY=0` (`mod.rs:67,112`).

### 9.3 What a child loop in the same process would have to switch off

A child built by `Agent::new(parts)` calls `memory_for_session` and would open the store, so:

1. **Memory itself**: `parts.config.memory.enabled = false` for the child. That returns None at
   `agent_service.rs:2191` before the `eprintln` of the `started_inside` branch. Setting
   `session.started_inside = parent id` instead also keeps memory off but prints the stderr line and is
   also what makes `index_pending` skip the entry.
2. With memory None the child's `rebuild_tools` omits `recall` and `remember`. For a fork child that
   has to keep the parent's `tools` byte for byte (section 0, point 2), pass the parent's tool list
   instead of rebuilding.
3. **No extract pass and no rule check**: both run only from `close_memory`, which runs from `Agent::
   close()` (line 835) and returns at once when `self.memory.is_none()` (line 2161). A child that never
   calls `close` and has memory None runs neither.
4. **No inject block**: `memory_block` returns None when `self.memory` is None (`?` at line 2095).
   `open_new_typed` and `add_task_typed` would otherwise add it to the child's task message.
5. **No indexing of the child's messages**: with option B (second journal) the child's session id must
   not get an index entry (or must set `started_inside`), because `index_pending` indexes every index
   entry without it (`index_service.rs:68`) and would store the child's messages, which a model wrote.
   With option A (records in the parent's journal) the existing `appended_messages` skips them.
6. The parent's own `close_memory` extract pass reads the parent's `self.messages`; child messages are
   not in that list, so the notes call does not see them.
7. `session_start` and `user_prompt_submit` hooks (section 7) also run in `open_new_typed`
   (lines 720-721, `session_start_hooks("new")`, `hooked_prompt`). A child should use an empty
   `HookRunner` or its own start path.

---------------------------------------------------------------------------------------------------

## 10. Settings

### 10.1 A new top level section such as `[agents]`

Files that change:

1. `src/models/config.rs`. A `#[derive(Debug, Clone, Serialize, Deserialize)] #[serde(default)] pub
   struct AgentsConfig { ... }` with `impl Default`. A field on `UmbraConfig` (`config.rs:52-189`, the
   struct has `#[serde(default)]` and the memory, plan and hooks fields are the last ones: `pub memory:
   crate::models::memory::MemoryConfig`, `pub plan: crate::models::plan::PlanConfig`, `pub hooks:
   crate::models::hook::HooksConfig`), and the value in `impl Default for UmbraConfig` (line 230). Memory,
   plan and hooks have their structs in their own model files (`models/memory.rs`, `models/plan.rs`,
   `models/hook.rs`); `PlanConfig` (`models/plan.rs:13`) is the smallest example: one `guard: String` plus
   a `#[serde(skip)] start` field that no file ever holds.
2. `src/models/settings_schema.rs`. Each leaf key needs a `SettingSpec` in one of the const arrays
   (`s!("agents.enabled", Behavior, "Sub agents", "...", Toggle, Next)`, macro at line 123, e.g. the
   `PLAN` array at line 289) or an `EXCLUDED` entry (line 53). `settings()` (line 301) concatenates the
   arrays, so a new array must be added to the concat list at line 303. A new `Section` enum value
   needs a `label`, an entry in `Section::ALL` (the array length is typed `[Section; 10]`) and a change
   to the test `assert_eq!(Section::ALL.len(), 10)` (line 391). Using an existing section (`Behavior`)
   avoids that.
3. `docs/configuration.md`: a new `### agents` heading in the Settings part (`configuration.md:336-787`
   lists the headings) with a table, and the starter file at `## A complete file` (line 94).

What the schema tests require (`settings_schema.rs:371-392`):
- `every_config_key_has_a_spec_or_an_exclusion`: serialize `UmbraConfig::default()` to TOML, collect every
  leaf path (tables recurse; arrays and empty tables are leaves; `environment.env` is a leaf) and fail for
  a path with no `spec_for` match and no `EXCLUDED` prefix. A `#[serde(skip)]` field is not a path. An
  `Option` field that is `None` is not serialized to TOML, so it is not a path either (that is why the
  test sets `keep_first_ratio`, `protect_recent_ratio` and `output_limit_chars` to `Some` first,
  `settings_schema.rs:356-358`); an optional `[agents]` key with no default would need the same line in
  the test.
- `every_spec_path_is_a_real_config_path`: every spec path without `*` must be a path of the default
  config (catches typos).
- `wildcards_and_sections_resolve`.

`umbra config set agents.enabled false` and the `/config` modal read the spec (`FieldKind`:
`Toggle`, `Integer{min,max}`, `Float`, `Percent`, `Text`, `Choice(&[..])`, `List`, `Map`, `Model`, `Url`,
`Secret`) and `Applies` (`Now`, `NextModelCall`, `NextSession`). `Model` is the kind for a
`provider/model` field. `services/settings_service.rs` does the parsing and the `toml_edit` write.

Merging: `config_repository.rs:15-27` `load_config`: defaults as JSON, then each file layer
(`~/.umbra/config.toml`, `<project>/.umbra/config.toml`, each `-c` file), `merge_values` (line 113:
objects merge key by key, everything else replaces), then `serde_json::from_value` into `UmbraConfig`. A
key Umbra does not know is ignored. Command line flags are applied afterwards by `apply_common`
(`run_service.rs:~72-100`).

### 10.2 `UMBRA_EVAL_CONFIG`

It is not read by the Umbra binary (no match in `src`). It is read by the eval runner
`evals/agents/umbra.mjs:19-25` (`armSettings`): `UMBRA_EVAL_CONFIG` is "top level TOML lines separated by
`;`, for example `edit_tool = true; finish_check = false`", written into the top level of a generated
`<home>/.umbra/config.toml` (`umbra.mjs:52`), and `UMBRA_EVAL_PROVIDER_CONFIG` the same for the lines
inside the eval provider's table. `evals/README.md:259-262`. So a setting is addressed by its config
path (a dotted key such as `compaction.max_context_tokens = 96000` is valid TOML on the top level), and a
key under `[agents]` could be set by `agents.enabled = false` in that variable with no code change in the
runner. Provider settings such as `thinking` cannot be dotted top level keys because the provider
table is defined after them, hence the second variable.

### 10.3 How per provider settings are structured

`[providers.<name>]` tables (`models/config.rs:397-479` `ProviderConfig`): `kind`, `base_url`,
`api_key_env`, `api_key`, `auth`, `headers`, `max_tokens`, `temperature`, `effort`,
`input_cost_per_mtok`, `output_cost_per_mtok`, `extra_body`, `replay_file`, `max_retries`, `stream`,
`send_reasoning`, `reasoning_history`, `reasoning_floor_tokens`, `reasoning_floor_share`,
`reasoning_floor_keep`, `reasoning_floor_elide_chars`, `preserve_thinking`, `context_window`, `thinking`,
`reply_limit`, `reply_limit_resend`, `reasoning_budget`, `reasoning_budget_after_change`,
`reasoning_budget_field`. Built in providers are added by `add_builtin_providers`
(`config_repository.rs:133`): `anthropic`, `openai`, `openrouter`, `local` (llama.cpp on port 8080),
`ollama`, `replay`. Named models: `[models.<name>] provider, model, label` (`NamedModel`,
`config.rs:752`), resolved by `resolve_model`; `-m opus` works with a named model.

An agent definition's `model` field can be a named model, a `provider/model` string, or empty (use the
session's model). `check_credentials(config, spec)` (`providers/mod.rs:180`) validates without a
request.

### 10.4 The CLI flags that turn features off

`src/cli.rs:327` `CommonArgs` (flattened into the run and other commands):

| Flag | Field | Line | Effect in `apply_common` (`run_service.rs:~88-95`) |
|---|---|---|---|
| `--no-mcp` | `no_mcp` | 353 | `config.mcp.enabled &= !common.no_mcp` |
| `--mcp a,b` | `mcp` | 358 | `config.mcp.only` |
| `--no-memory` | `no_memory` | 356 | `config.memory.enabled &= !no_memory && !memory_off_by_env()` (also `UMBRA_MEMORY=0`) |
| `--no-skills` | `no_skills` | 362 | `config.skills.enabled &= !no_skills` |
| `--no-instructions` | `no_instructions` | 365 | `config.instructions.enabled &= !no_instructions` |
| `--no-source a,b` | `no_source` | 369 | `disable_sources` |
| `--no-hooks` | `no_hooks` | 372 | `config.hooks.enabled &= !no_hooks` |
| `--trust-project-hooks` | `trust_project_hooks` | 375 | `config.hooks.trust_this_run` |
| `--no-compact` (run only) | `no_compact` | 296 | `compaction.enabled` |

A matching flag, for example `--no-agents`, goes in `CommonArgs` next to `no_hooks`, in `apply_common`
(`config.agents.enabled &= !common.no_agents`), and in `restart_args` (`run_service.rs:313-318`, which
rebuilds the argument list for the restart after `/update`; the other `--no-*` flags are listed there),
and in the telemetry flag list if flags are counted (`telemetry/features.rs`, not checked). The command
line page `docs/command-line.md` and `docs/discovery.md:122-129` (the table "Turn off ... For one run")
list these flags.

---------------------------------------------------------------------------------------------------

## 11. Tests

### 11.1 The replay provider and the script format

`src/services/providers/replay.rs`, module comment (verbatim):

```
//! A scripted provider that returns replies from a JSON file in order. ...
//! The file is a JSON array. Each entry is either a string (the reply text) or an object
//! `{"content": "...", "tool_calls": [{"name": "bash", "arguments": {"command": "ls"}}]}`, or
//! `{"error": {"status": 400, "body": "prompt is too long"}}` to make that call fail the way a
//! server would. An object may also have `"sleep_ms"`: the call waits that long first, the way a
//! slow model does, and Ctrl+C ends the wait. `"finish_reason"` sets the reason the reply ended,
//! such as `length` for a reply cut at the reply limit.
//!
//! When `UMBRA_REPLAY_RECORD` names a file, every request is appended to it as one JSON line
//! holding the messages and tool names, so a test can read exactly what the model was sent.
```

Model string `-m replay/<path to script.json>`. A `{"title_reply": "..."}` entry answers the title
request wherever it is in the file (`is_title_request`, line 104: first message starts with "You name
coding sessions"; title requests are not recorded). Tool call ids are `replay_{number}_{i}`
(`scripted_response`, line 145). `scripted_response` sets `usage` and `cost` to their defaults (zero):
a script cannot say how many tokens a reply used. `raw` is the script entry.

A record line (`record_request`, line 123):

```json
{ "messages": [ { "role", "content", "tool_call_id", "tool_calls", "images": [ {media_type,width,height,bytes,source} ] } ... ], "tools": ["bash","edit"] }
```

`extra` is not recorded, nor which provider instance made the request.

Test helper from `tests/agent_loop.rs:11-15` and an example (lines 18-33):

```rust
fn script(scratch: &Scratch, replies: serde_json::Value) -> String {
    let path = scratch.write("script.json", &replies.to_string());
    format!("replay/{}", slash(&path))
}
...
let model = script(&scratch, json!([
    { "content": "Writing the file.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt && cat out.txt" } }] },
    { "content": "Done.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT && echo the answer" } }] }
]));
let traj = scratch.path("run.traj.json");
let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--cwd", &slash(&work), "-o", &slash(&traj), "write a file"]);
assert_eq!(output.status.code(), Some(0), "{}", text(&output));
```

### 11.2 Test helpers (`tests/common/mod.rs`)

`Scratch` (line 14: `new`, `write`, `path`, removed on drop), `run_umbra(home, args)` (55: the real binary
with `UMBRA_HOME_OVERRIDE`, `UMBRA_RETRY_BASE_MS=10`, `NO_COLOR=1`, `UMBRA_UPDATE_CHECK=0`,
`UMBRA_MEMORY=0`, stdin null), `umbra_command` (92, also removes `UMBRA_SESSION_ID`, `UMBRA_CONTROL_DIR`,
`UMBRA_TELEMETRY*`), `run_umbra_with(home, args, envs, input)` (117), `run_umbra_typing_after` (137),
`Running` (156: `start`, `type_line`, `close_stdin`, `ctrl_c`, `finish`), `replay_model(scratch, name,
&Value)` (250), `recorded_requests(path) -> Vec<Value>` (257), `read_trajectory`, `text`, `slash`,
`write_png`. `tests/common/screen.rs` is the screen reader for fullscreen tests.

How a test asserts on requests: set `UMBRA_REPLAY_RECORD` to a file, read it with `recorded_requests`,
and look at `requests[n]["messages"]` and `requests[n]["tools"]`
(`agent_loop.rs:104-116`: `requests.len() == 3`, `second[second.len() - 2]` is the model's own reply).
It also asserts on `read_trajectory(&traj)["info"]["exit_status"]`, `["info"]["model_stats"]`,
`["messages"]` roles.

For requests at the HTTP level: `tests/anthropic_stream.rs` starts a fake Anthropic server on
`127.0.0.1:0` (`start_server(answers: Vec<Answer>) -> (String, Arc<Mutex<Vec<Received>>>)`, line 45).
`Answer` is `Stream { events, close_early }`, `Json(status, body)` or `Drop`; each request gets the next
answer in order and is logged as `Received { headers, body }`. A config with
`[providers.anth] kind = "anthropic" base_url = <url> api_key = "test-key"` points Umbra at it
(`anthropic_stream.rs:~326`). Events can set `usage` (`input_tokens`, `cache_read_input_tokens`,
`cache_creation_input_tokens`, `output_tokens` in `message_start`/`message_delta`), so cost and token
roll up can be tested there, and `body["tools"]`, `body["system"]` and the `cache_control` marks can be
read exactly (`anthropic_stream.rs:~340`: "at most four breakpoints"). `tests/effort.rs:56` has the same
idea for the openai kind (`serve(listener, bodies, replies)`), and `tests/interrupt.rs:189` an endless
stream server for Ctrl+C. `tests/acp.rs:39` `Editor` is a simulated editor over stdin and stdout with
`updates_of("usage_update")`.

### 11.3 Scripting a parent and a child with the current replay provider

The current provider cannot interleave two conversations from one script file as it stands, for these
reasons:
- One `ReplayProvider` holds one cursor (`next`, line 28) over one file. If the child is made with
  `create_provider(config, "replay/<same file>")` it is a new `ReplayProvider` with `next: 0`, so it
  replies with entry 1 again.
- If the child shares the parent's provider object, calls come in the order the code makes them, which
  is deterministic because the child runs inside the parent's tool call: parent reply 1 (the agent call),
  child replies 1..m, parent reply 2. A single script can list them in that order. A child cannot share
  the parent's provider when it runs on another thread or when the parent's `Agent` holds the provider
  `&mut` during the tool call.
- Two script files are the workable arrangement now: the parent `-m replay/parent.json`, and the agent
  definition's `model: replay/child.json`. Each provider has its own cursor.
- The record file is one JSON line per request in time order across both providers. Requests are told
  apart only by content (the system message text, `messages.len()`, the `tools` list); no field names
  the provider or session. A test that must tell them apart can use a distinct first user message for
  the child.
- Script entries cannot carry `usage`, so cost or cache roll up needs either a small change to
  `scripted_response` (read `usage` and `cost` from the entry) or the fake Anthropic server.
- A parallel child (two threads) makes the record order nondeterministic; a test would need per
  provider record files, which needs a change to `record_request` (it reads one global
  `UMBRA_REPLAY_RECORD`).

### 11.4 `tests/documentation.rs`

Applies to `README.md` and every `.md` file directly in `docs/` (`pages()`, line 21). Three tests:

1. `every_page_is_listed_in_the_index` (line 197): every page in `docs/` other than `README.md` is linked
   from `docs/README.md` (link targets outside code fences).
2. `every_relative_link_and_anchor_exists` (line 205): each relative link target exists, and an `#anchor`
   into a `.md` page names a heading (anchors by `slug`).
3. `no_page_uses_a_banned_phrase_or_a_dash` (line 232), over prose lines (outside fenced code, inline code,
   link targets, HTML comments, and lines between `<!-- doc-style: off -->` and `<!-- doc-style: on -->`):
   - no phrase from `docs/style-rules.txt` (whole word, case insensitive; the list includes "worth
     noting", "to be clear", "honest", "honestly", "plainly", "rather than", "not only", "not just",
     "surface", "reach for", "moving parts", "sweet spot", "deep dive", "blows up", and more),
   - no em dash or en dash,
   - no spaced hyphen used as a dash (` - `),
   - no hyphenated word of the form `abc-def` made only of letters (`is_hyphenated`), unless allowed
     (`ALLOWED_HYPHENATED`), all capitals, or a path, URL or file name.

It does not check ticket numbers (AGENTS.md says the writer checks that), hook event counts, settings
tables, or that example output is true.

### 11.5 `tests/golden` and `tests/snapshots`

- `tests/golden/default_request_windows.json`: the first request of a default session recorded from the
  1.0.0 release on Windows (`messages` with the system prompt and the task, and `tools`: `bash`, `edit`).
  Used by `tests/plan_mode.rs:131-133` to assert the request is unchanged when plan mode is off.
- `tests/golden/hooks/requests-{linux,macos,windows}.jsonl`: recorded hook stdin lines for each
  operating system, compared in `tests/hooks.rs:90-98`; `UMBRA_UPDATE_GOLDEN=1` rewrites them.
- `tests/golden/markdown/*.txt`: rendered markdown at widths 40 and 80 (`emphasis_*`, `fenced_code_*`),
  and `tests/golden/mermaid/`.
- `tests/snapshots/`: untracked in git (`git status` shows `?? tests/snapshots/`), 23 `.new.png` files
  named `agent_tasks_*`, `agent_chat_*`, `acp_registry_cards`, `speech_model_dialog_*`,
  `toast_ticket_not_created`. No Rust test refers to `tests/snapshots` (the only `snapshots` match in
  `src` is an unrelated word in `change_summary_service.rs`). They are not Umbra test data.

---------------------------------------------------------------------------------------------------

## 12. Usage and cost

### 12.1 Cost per call

`providers/pricing.rs:50-57`:

```rust
pub fn cost_of(usage: &Usage, price: Option<Price>) -> f64 {
    let Some(p) = price else { return 0.0 };
    let per = 1_000_000.0;
    usage.input_tokens as f64 * p.input / per + usage.output_tokens as f64 * p.output / per + usage.cache_read_tokens as f64 * p.cache_read / per + usage.cache_write_tokens as f64 * p.cache_write / per
}
```

`Price { input, output, cache_read, cache_write }` per million tokens (`pricing.rs:10-15`). `price_for(model,
config)` (line 43): the provider's `input_cost_per_mtok` and `output_cost_per_mtok` when both are set
(`standard()`: cache read 10%, cache write 125% of input), otherwise the first prefix match in
`PRICE_TABLE` (lines 26-38, `claude-fable-5-1` through `claude-haiku-4-5`); a model with no match costs 0.
The provider computes it in `send` (`anthropic.rs:211`, `openai.rs:179`):
`response.cost = cost_of(&response.usage, price_for(&self.model, &self.config))`. Each provider call
therefore carries its own cost; a child on another model is priced with that model's row.

`docs/cost.md:35-52` lists the four token counts and says that "The total in the status bar adds the
cost of every model call of the loop, every compaction summary and the request for the session title."
`model_stats.input_tokens` is input + cache read + cache write (`agent_service.rs:1471`).

### 12.2 Where the totals are kept

`Agent::record_usage` (`agent_service.rs:1469-1475`):

```rust
self.stats.instance_cost += response.cost;
self.stats.input_tokens += response.usage.input_tokens + response.usage.cache_read_tokens + response.usage.cache_write_tokens;
self.stats.output_tokens += response.usage.output_tokens;
self.stats.cache_read_tokens += response.usage.cache_read_tokens;
self.stats.reasoning_tokens += response.usage.reasoning_tokens;
```

and `self.stats.api_calls += 1` (line 1034). Summary and title costs are added elsewhere
(`agent_service.rs:700`). The same `self.stats` is used for:
- the step and cost limits: `check_limits` (line 1160-1165) compares `api_calls - baseline.0` with
  `step_limit` and `instance_cost - baseline.1` with `cost_limit`;
- the trajectory `info.model_stats` (`trajectory_info`) and the journal `s` lines;
- the session index entry (`api_calls`, `cost`, `write_index`, line 2045);
- the status bar (`StatusInfo.cost`, line 1442) and ACP `usage_update` (`report_usage`, line 1464);
- the template variables `n_model_calls`, `model_cost` (line 2000).

`UsageService` (`services/usage_service.rs`) is not a per call cost service. It polls the Claude weekly
usage endpoint for a Claude Code login (`WeeklyUsage { percent, resets_at, stale, five_hour }`) and reads
rate limit headers from replies (`from_headers`, called from `anthropic.rs:277`). A child's replies on
the same login call `from_headers` too, so they update the weekly percent without further code.

### 12.3 What the status bar shows

`utils/status_bar.rs:120`: `vec![context_segment, time_segment, cost_segment, model_segment,
usage_segment]`. The cost segment (`status_bar.rs:249`) shows `${:.2}` of the session cost, left out
when it is 0 or less. The context segment is the compaction estimate (share of the window and tokens, with
the trigger mark `┊`). The time segment is `work_clock`. The model segment is the model string. The
usage segment is the weekly percent. The bar is drawn from `StatusInfo` built in `Agent::show_status`
(`agent_service.rs:1442`) and published with `screen`.

### 12.4 Where a child's tokens and cost would be added

1. Add the child's `ModelStats` (its `RunResult.stats`, `agent_service.rs:68-77`, returned by `run`) to the
   parent's `self.stats` after the child ends: `instance_cost`, `api_calls`, `input_tokens`,
   `output_tokens`, `cache_read_tokens`, `reasoning_tokens`, `compactions`. A helper next to
   `record_usage` is the natural place. Decide whether the child's `api_calls` count against the
   parent's `step_limit` (they do if added to `self.stats.api_calls`) and whether its cost counts
   against `cost_limit` (it does if added to `instance_cost`).
2. During the child's run the parent's status bar and ACP `usage_update` are not updated, because
   `report_usage` and `show_status` run in the parent between steps. Either the child's events forward
   `usage(used, window, cost)` as the parent's cost plus the child's, or the parent calls
   `report_usage` when the child ends. The child's own `show_status` would draw the child's context
   estimate into the shared screen status bar (`screen` is global) unless it is switched off for the
   child.
3. The journal: the parent's `s` lines pick up the merged totals on the parent's next `save` after the
   tool call, because `changed_info` compares the serialized `model_stats`. A new field in
   `ModelStats` (for example `sub_agent_cost`) needs `stats_line` (`journal_repository.rs:186`) and
   `apply_stats_line` (`journal_repository.rs:203`) updated, because the `s` line holds only the six
   integer counters and the cost; a change in a field they do not list is not written (the `pairs` array
   in `stats_line` is the only place that is diffed). `cache_write_tokens` is not in `ModelStats` today.
4. Per call detail stays on each assistant message (`extra.cost`, `extra.usage`,
   `assistant_message`, `agent_service.rs:2241`); a child's calls have their own assistant messages in
   the child's own record (section 5.6), so the parent's journal holds only the totals unless the tool
   result copies a summary into `extra.sub_agent`.
5. Display: `docs/cost.md` (the sentence about what the total adds up), and `docs/sessions.md` (what the
   index entry's `cost` and `api_calls` include).

---------------------------------------------------------------------------------------------------

## 13. Other state a child `Agent` touches (checked from `agent_service.rs`)

Not requested, but each item changes the design of "a second run of the loop in the same process":

| State | Where | Effect on a child |
|---|---|---|
| Control folder (`CURRENT` static) | `control_service::open` 636, `write_state` 400, `take_requests` 365, `close` 839 | `umbra session ...` requests meant for the parent would be taken by the child; `close` removes the folder |
| `live::take_requests` | 350 | the fullscreen view's requests (model change, mode) would be consumed by the child |
| `work_clock` | 646, 649, 838 | `start`/`stop` are global counters; the child's `stop` would stop the parent's clock |
| Environment and MCP | `parts.environment.close()`, `parts.mcp.close()` (840-841) | A child must not close the parent's `Arc<McpManager>`; `Box<dyn Environment>` is not shared, so a child needs its own environment value (a new shell; `persistent_shell` state is not shared) |
| Interaction | `parts.interaction` (`Interaction`, `interaction_service.rs:56`) | `Interaction::detached(mode)` builds one that never asks. In confirm mode a child's commands are confirmed through `events.confirm` (ACP) or the terminal prompt; `interactive` true makes the child read stdin (`console::start_reading_stdin`) |
| Title job, follow up prompt | `run` loop 656 (`follow_up`) | `run` asks the person for a follow up task after a reply; a child must use `run_turn` only |
| Compaction | `CompactionState` is a field of `Agent` (line 228) | A child has its own state, window and records; `index_before_compaction` needs memory None |
| Telemetry | `telemetry::started/used` global | counts the child's tool calls and model requests as part of the process |
| Interrupt | `interrupt::take` in the loop (1030, 1805) | A child on the parent's thread sees the same flags (section 1.3) |

---------------------------------------------------------------------------------------------------

## 14. Open questions the TDD has to settle (each needs a measurement or a decision)

1. Does a changed `output_config.effort` (or `max_tokens`) between parent and fork child keep the cache
   read of messages on the Anthropic API? Test with the fake server plus one live call.
2. What is the lifetime of an ephemeral entry, and does the child's request refresh the parent's
   entries? The repository gives no number.
3. llama.cpp with more than one slot: does the child's request land in the slot holding the parent's
   prompt? Umbra sets no `id_slot`. Observe `cached_tokens` and `timings.cache_n` per call.
4. Does the ACP schema in use have any field that links one tool call to another?
5. Whether a child's `api_calls` and cost count against the parent's `step_limit` and `cost_limit`.
6. Whether a fork child's copied history must drop the parent's memory block messages
   (`extra.memory_block`) and hook context.
