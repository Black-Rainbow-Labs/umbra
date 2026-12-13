# Umbra agent loop: map for the sub agent design

Source read: `src/services/agent_service.rs` (2,601 lines), `agent_hooks.rs`, `action_parser.rs`,
`edit_tool_service.rs`, `tool_search_service.rs`, `interaction_service.rs`, `compaction_service.rs`,
`finish_check_service.rs`, `plan_guard_service.rs`, `plan_service.rs`, `output_spill_service.rs`,
`run_service.rs`, `work_clock.rs`, `control_service.rs`, `utils/interrupt.rs`, `utils/console.rs`,
`models/action.rs`, `models/message.rs`, `models/config.rs`, `models/trajectory.rs`, the
`observation_*.jinja` templates, and the docs `architecture.md` and `how-it-works.md`. Nothing was
built or run. All paths are relative to `~/Documents/dev/umbra`. Line numbers are
from the working tree at the time of reading (branch `main`, commit `f285690`).

In this report "the child" is the sub agent and "the parent" is the agent whose model called the
`task` tool. `agent_service.rs` is abbreviated `AS`.

---

## 1. The agent struct and its state

### The struct

The agent is `Agent`, `AS:156-224`. Its loop methods are in `impl Agent` blocks in `AS` and in
`src/services/agent_hooks.rs`, which `AS:63-64` includes as a child module with
`#[path = "agent_hooks.rs"] mod agent_hooks;` (its methods use `pub(super)` and `use super::Agent;`).

```rust
pub struct Agent {
    parts: AgentParts,
    templates: Templates,
    tools: Vec<ToolSpec>,
    mcp_tools: Vec<McpTool>,
    deferred: bool,
    loaded: BTreeSet<String>,
    messages: Vec<Message>,
    stats: ModelStats,
    format_errors: u32,
    started: Instant,
    exit: (String, String),
    compaction: CompactionState,
    baseline: (u32, f64),
    mcp_version: u64,
    next: Option<NextSession>,
    quit_requested: bool,
    update_after_turn: bool,
    announced_failures: BTreeSet<String>,
    title_job: Option<std::thread::JoinHandle<Option<(String, String, f64)>>>,
    titled: bool,
    finish_check: FinishCheck,
    journal: JournalWriter,
    index_written_at: Option<Instant>,
    trajectory_written: Cell<Option<u64>>,
    guard: Option<GuardState>,
    dir_paths: Option<WorkspaceGuard>,
    cut_resend: bool,
    changed_in_turn: bool,
    after_check: AfterCheck,
    memory: Option<MemorySession>,
    plan_snapshot: Option<Snapshot>,
    pending_hook_records: Vec<Value>,
    pending_hook_context: Option<String>,
    prompt_refused: Option<String>,
    reply_hooks: Option<agent_hooks::ReplyHooks>,
}
```

(Doc comments removed from the excerpt. The real struct has one on most fields.)

The caller supplies `AgentParts`, `AS:121-142`:

```rust
pub struct AgentParts {
    pub config: UmbraConfig,
    pub provider: Box<dyn Provider>,
    pub environment: Box<dyn Environment>,
    pub mcp: Arc<McpManager>,
    pub interaction: Interaction,
    pub context: RunContext,
    pub vars: Value,
    pub trajectory_path: PathBuf,
    pub config_record: Value,
    pub cwd: PathBuf,
    pub session: SessionInfo,
    pub events: Box<dyn AgentEvents>,
    pub hooks: HookRunner,
}
```

### Every field

| Field | Type | What it is for |
|---|---|---|
| `parts` | `AgentParts` | Everything the caller built (table below). |
| `templates` | `Templates` | The system, instance, observation, format error, compaction templates, chosen by `Templates::resolve` at `AS:253` from `action_format` and `finish`. |
| `tools` | `Vec<ToolSpec>` | The tool definitions sent with every request. Rebuilt by `rebuild_tools` (`AS:279`). `tools[0]` must be `bash`, several places index `[1..]`. |
| `mcp_tools` | `Vec<McpTool>` | Every tool of the ready MCP servers, refreshed by `refresh_mcp` (`AS:313`). |
| `deferred` | `bool` | True when MCP tools are sent by name only behind `tool_search`. |
| `loaded` | `BTreeSet<String>` | Deferred tools loaded so far, by full name. |
| `messages` | `Vec<Message>` | The one linear conversation. Index 0 is the system message. |
| `stats` | `ModelStats` | Totals: calls, tokens, cost, compactions. Section 6. |
| `format_errors` | `u32` | Replies in a row that could not be used. Three ends the run (`max_consecutive_format_errors`). |
| `started` | `Instant` | Start of the wall time limit. Reset by `start_turn_limits` (`AS:787`). |
| `exit` | `(String, String)` | Exit status and submission of the last `end_turn` (`AS:811`). Copied into `RunResult`. |
| `compaction` | `CompactionState` | Window, last reported request size, tool token estimate, compaction records, warning flags (`AS:227-242`). |
| `baseline` | `(u32, f64)` | Calls and cost already spent when this run or turn started. The step and cost limits count from here. |
| `mcp_version` | `u64` | The MCP manager version when tools were last read. |
| `next` | `Option<NextSession>` | `/clear`, `/resume` or restart asked at the follow up prompt. |
| `quit_requested` | `bool` | `/quit` typed while the agent works. Checked at the top of `step`. |
| `update_after_turn` | `bool` | `/update` typed while the agent works. |
| `announced_failures` | `BTreeSet<String>` | MCP server failures already printed in the inline view. |
| `title_job` | `Option<JoinHandle<...>>` | Background request for the session title, after the first turn. |
| `titled` | `bool` | The title was already requested. |
| `finish_check` | `FinishCheck` | The turn end check (section 11). |
| `journal` | `JournalWriter` | Appends each step to `<trajectory>.journal.jsonl`. |
| `index_written_at` | `Option<Instant>` | When `~/.umbra/sessions/<id>.json` was last written. |
| `trajectory_written` | `Cell<Option<u64>>` | Hash of the trajectory JSON last written. |
| `guard` | `Option<GuardState>` | The workspace guard (`workspace_guard_service.rs:21`), built in `Agent::new` from `config.environment`, `cwd`, `environment.is_local()`. |
| `dir_paths` | `Option<WorkspaceGuard>` | Shell directory to relative path mapping for `environment.show_cwd`. |
| `cut_resend` | `bool` | The last reply was cut at the provider's reply limit. |
| `changed_in_turn` | `bool` | The turn changed a file. Sent to the provider as `set_files_changed` (`AS:1218`). |
| `after_check` | `AfterCheck` | Whether the next requests after the turn check message go out with thinking off. |
| `memory` | `Option<MemorySession>` | Memory between sessions. Holds an open SQLite store. |
| `plan_snapshot` | `Option<Snapshot>` | Folder snapshot for the plan guard's changed files check. |
| `pending_hook_records` | `Vec<Value>` | Hook run records waiting for the next message. |
| `pending_hook_context` | `Option<String>` | `session_start` context waiting for the next user message. |
| `prompt_refused` | `Option<String>` | A `user_prompt_submit` hook refused the line. Ends the turn with `HookBlocked`. |
| `reply_hooks` | `Option<agent_hooks::ReplyHooks>` | What the hooks decided for the actions of the current reply. |

`CompactionState` (`AS:227-242`) has `window: Option<u64>`, `reported: Option<ReportedSize>`,
`tools_tokens: u64`, `records: Vec<CompactionRecord>`, `stuck_warned: bool` and
`summary_failed_at: Option<u64>`.

### How it is built

There are two construction paths and both end in `Agent::new` (`AS:249`):

```rust
pub fn new(mut parts: AgentParts) -> Self
```

1. **Terminal run.** `run_service::run_task` (`src/services/run_service.rs:166`) loads the config,
   starts MCP once (`start_mcp`, `:482`), and for each session calls `run_session` (`:441-455`):

   ```rust
   fn run_session(args: &RunArgs, run: SessionRun, context: &RunContext, resumed: Option<ResumedSession>, opening: (String, String)) -> Result<RunResult>
   ```

   It calls `session_for_run` (`:661`) for a `SessionInfo` and trajectory path, makes
   `Box::new(TerminalEvents::default())`, builds an `AgentSession` (`:708-718`) with
   `mcp: Some(run.mcp)`, calls `build_agent`, then `agent.run(opening)`.

2. **ACP.** `services/acp/session.rs:362-377` (`build_session`) builds
   `Interaction::detached(Mode::Yolo)` and an `AgentSession { ..., mcp: None }`, calls
   `build_agent`, and then drives the agent turn by turn with
   `add_task` or `open_new` (`:185`/`:189`), `start_turn_limits` (`:207`), `run_turn` (`:208`) and
   `end_turn` (`:209`). This is the existing precedent for using an `Agent` without `run`.

`build_agent` (`run_service.rs:726-747`):

```rust
pub fn build_agent(mut config: UmbraConfig, cwd: &Path, context: &RunContext, interaction: Interaction, run: AgentSession) -> Result<Agent>
```

What it does, in order: `create_provider(&config, &config.model)` (or the `NoProvider` stub when
`run.need_provider` is false); `resolve_output_limit`; `create_environment(&config.environment, cwd)`;
`connect_mcp` (reuses `run.mcp` when given, and with no terminal waits until servers settle);
`mcp.set_image_settings`; builds the template `vars` from `platform_vars()`,
`environment.template_vars()`, `context_vars(context)`, plus `mcp_instructions`, `model_name`,
`unattended` (from `interaction.unattended`, `:739`), `provider_kind`; builds `config_record`; builds
`HookSession` and `session_hooks(&config, cwd, hook_session, trust)`; then calls
`Agent::new(AgentParts { config, provider, environment, mcp, interaction, context: context.clone(),
vars, trajectory_path: run.trajectory_path, config_record, cwd: cwd.to_path_buf(), session:
run.session, events: run.events, hooks })`.

`Agent::new` itself (`AS:249-275`) resolves `requirement_check` and compaction settings for the
provider kind, calls `resolve_window` (which may ask the provider for its context window, `AS:256`),
decides `deferred`, builds `FinishCheck`, `JournalWriter::new(journal_path(&parts.trajectory_path))`,
`GuardState::from_config`, opens memory with `memory_for_session`, and calls `rebuild_tools`.

### Shared handles and owned values

There is no `Rc` anywhere in the agent. One field is an `Arc`.

| Part | Type | Shared or owned | What a child needs |
|---|---|---|---|
| `parts.mcp` | `Arc<McpManager>` | Shared handle. Internally `Mutex<BTreeMap<..>>` and an `AtomicU64` version (`mcp/mod.rs:55-62`). `McpManager::call` clones the client `Arc` and locks it for the call (`mcp/mod.rs:275-287`). | Clone the `Arc`. |
| `parts.provider` | `Box<dyn Provider>` (`Provider: Send`, methods take `&mut self`, `providers/mod.rs:119`) | Owned, stateful (reply kind, files changed flag). Not `Clone`. | Its own provider from `create_provider(&config, &model)`. `side_provider` (`AS:463-467`) is the existing example. |
| `parts.environment` | `Box<dyn Environment>` (`environment/mod.rs:15`) | Owned. `LocalEnvironment` holds the persistent shell state file and the change summary snapshot (`environment/local.rs:17-26`). `DockerEnvironment` owns a container. | Its own from `create_environment(&config.environment, cwd)` (own shell state and own snapshot), or the parent's box moved in for the call. |
| `parts.interaction` | `Interaction` (`interaction_service.rs:56`) | Owned, not `Clone` (holds compiled `Regex` whitelist). Fields `mode`, `confirm_exit`, `keep_open`, `interactive`, `unattended`. | A new one: `Interaction::new(mode, &config.whitelist_actions, false)` or `Interaction::detached(mode)` (`:84`). |
| `parts.hooks` | `HookRunner` (`hooks/mod.rs:54`) | Owned. Holds hook processes, records, stop state, counters. Not `Clone`. | `HookRunner::empty()` (`hooks/mod.rs:81`) or one from `session_hooks`. |
| `parts.events` | `Box<dyn AgentEvents>` | Owned. | `Box::new(NoEvents)` or a wrapper that reports under the parent's `task` run. |
| `parts.config` | `UmbraConfig` | Owned, `Clone`. | A clone with changes (limits, `edit_tool`, memory off, `mode`). |
| `parts.context`, `parts.vars`, `parts.config_record`, `parts.cwd`, `parts.session`, `parts.trajectory_path` | `RunContext`, `Value`, `Value`, `PathBuf`, `SessionInfo`, `PathBuf` | Owned, cloneable. | Clones, with `vars["unattended"]` set for the child (see section 13). |
| `memory` | `Option<MemorySession>` | Owned, holds a store handle. | `None`. |
| `messages` | `Vec<Message>` | Owned. | Fresh list or a copy of the parent's. |

The agent is a plain value built from owned parts. There is no way to make a second conversation
inside one `Agent`. A child is a second `Agent` value.

---

## 2. The loop

### Call chain

```
run_task (run_service.rs:166)
  run_session (run_service.rs:441)
    Agent::run (AS:624)                       turns: loop { run_turn; follow_up }
      Agent::run_turn (AS:795)                steps: loop { step; save }
        Agent::step (AS:1003)                 one model call and the actions of one reply
          call_model (AS:1181)
            call_model_compacting (AS:1191)
              call_model_once (AS:1205)       provider.complete(&messages, &tools)
          parse_actions (AS:1480)
            action_parser::parse_tool_reply / parse_text_reply
          reply_ends_turn (AS:1495)           reply with no action: ends the turn
          execute_actions (AS:1765)           the actions, one after the other
            execute (AS:1818)
              execute_untimed (AS:1832)       the dispatch on the action kind
          push_observations (AS:1912)         one result message for each action
```

ACP skips `run` and calls `add_task`/`open_new`, `start_turn_limits`, `run_turn`, `end_turn`
(`acp/session.rs:185-209`).

### Functions

| Function | Signature (verbatim) | Lines | What it does |
|---|---|---|---|
| `Agent::run` | `pub fn run(&mut self, opening: Opening) -> Result<RunResult>` | `AS:624-667` | Opens the session (`open_new_typed` or `open_resumed` plus `add_resumed_task`), saves, opens the control folder (`control_service::open`, `:636`), starts reading stdin, then loops: `work_clock::start`, `run_turn`, `work_clock::stop`, `after_turn`, `show_turn_end`, `turn_end_hooks`, plan approval, `follow_up`. On exit calls `end_turn`, `finish_title_job`, `save`, `save_trajectory_file`, `close`, and returns `RunResult`. |
| `Agent::run_turn` | `pub fn run_turn(&mut self) -> TurnEnd` | `AS:795-807` | Calls `step` in a loop and `save` after each. Returns when a step returns `Step::Exit`. An `Err` from `step` becomes `TurnEnd { status: "ModelError", submission: format!("{error:#}") }`. |
| `Agent::step` | `fn step(&mut self) -> Result<Step>` | `AS:1003-1081` | Interrupt check, `apply_ui_requests`, `publish_state`, quit and hook end checks, human mode, `add_queued_messages`, `check_limits`, `compact_if_needed`, `refresh_mcp`, `stats.api_calls += 1`, `call_model`, `record_usage`, parse, then either `reply_ends_turn`, `format_error`, or push the assistant message, ask for confirmation and `execute_actions`. |
| `call_model` | `fn call_model(&mut self) -> Result<ModelResponse>` | `AS:1181-1187` | Telemetry around `call_model_compacting`. Maps the error to `"model call failed: {message}"`. |
| `call_model_compacting` | `fn call_model_compacting(&mut self) -> Result<ModelResponse, ProviderError>` | `AS:1191-1202` | On a context overflow error, runs `compact_by_summary(CompactionReason::Overflow, "")` and calls once more. |
| `call_model_once` | `fn call_model_once(&mut self) -> Result<ModelResponse, ProviderError>` | `AS:1205-1225` | Sets the reply kind and files changed flag on the provider, `finish_check.count_request()`, `self.parts.provider.complete(&self.messages, &self.tools)?`, then stores the reported request size in `compaction.reported`. This is the one model call. |
| `parse_actions` | `fn parse_actions(&self, response: &ModelResponse) -> Result<Parsed, String>` | `AS:1480-1490` | Calls `parse_tool_reply(response, &self.callable_tools(), finish)` in tool mode or `parse_text_reply` in text mode. |
| `execute_actions` | `fn execute_actions(&mut self, actions: &[Action]) -> Result<Step>` | `AS:1765-1814` | Runs the actions in order (section 4). |
| `execute` | `fn execute(&mut self, action: &Action) -> Observation` | `AS:1818-1828` | Adds telemetry, start time and duration around `execute_untimed`. |
| `execute_untimed` | `fn execute_untimed(&mut self, action: &Action) -> Observation` | `AS:1832-1859` | The dispatch. Plan refusal first, then `match action` (section 3). This is one action. |
| `push_observations` | `fn push_observations(&mut self, actions: &[Action], outputs: &[Observation], reason: Option<&str>) -> Result<()>` | `AS:1912-1969` | One result message for each action (section 5). |
| `reply_ends_turn` | `fn reply_ends_turn(&mut self, response: &ModelResponse) -> Step` | `AS:1495-1512` | A reply with no action. Pushes the assistant message, saves a plan when planning, applies the finish check, applies stop hooks, then `Step::Exit(REPLIED_STATUS.into(), response.content.trim().to_string())`. |
| `Agent::end_turn` | `pub fn end_turn(&mut self, end: &TurnEnd)` | `AS:811-816` | Pushes `Message::exit(&end.status, &end.submission)`, sets `self.exit`, saves. |

The step result type (`AS:114-118`):

```rust
enum Step {
    Continue,
    Exit(String, String),
}
```

### Where a turn ends and how the final reply is returned

A turn ends when `step` returns `Ok(Step::Exit(status, submission))`, which `run_turn` converts to
(`AS:144-150`):

```rust
pub struct TurnEnd {
    pub status: String,
    pub submission: String,
}
```

`run_turn` returns that `TurnEnd` to its caller. In the reply style the successful ending is
`Step::Exit(REPLIED_STATUS.into(), response.content.trim().to_string())` at `AS:1511`, with
`REPLIED_STATUS = "Replied"` (`AS:103`). So the child's final reply text is
`TurnEnd.submission` when `TurnEnd.status == "Replied"`. `is_success(status)` (`AS:107`) is true for
`"Replied"` and `"Submitted"`. The other statuses that `step` can produce, with their submissions:

| Status | Where | Submission |
|---|---|---|
| `LimitsExceeded`, `TimeExceeded` | `check_limits` (`AS:1162`, `:1175`) | empty |
| `RepeatedFormatError` | `format_error` (`AS:1742`) | empty |
| `ModelError` | `run_turn` (`AS:800`) | the error text |
| `Interrupted` | `interrupted` (`AS:1125`, `:1129`) | empty |
| `UserQuit` | `AS:1014`, `human_step` | empty |
| `HookBlocked`, `HookEnded` | `AS:1017`, `:1020` | the reason |
| `Submitted` | `execute_actions` (`AS:1813`) | the text after the sentinel line |

`Agent::run` copies the last `TurnEnd` into `self.exit` through `end_turn` and returns it as
`RunResult.exit_status` and `RunResult.submission` (`AS:66-77`, `:666`). `RunResult` also carries
`stats: ModelStats`. The `Agent` has no public getter for `stats` (the field is private). The only
public readers are `messages()` (`AS:856`), `plan_phase()`, `plan_text()`.

---

## 3. Tools

### How the tool list is assembled for each request

`Agent::rebuild_tools`, `AS:279-301`:

```rust
fn rebuild_tools(&mut self) {
    self.tools = if self.parts.config.action_format != ActionFormat::Tools {
        Vec::new()
    } else if self.deferred {
        let loaded: Vec<McpTool> = self.mcp_tools.iter().filter(|t| self.loaded.contains(&t.qualified_name())).cloned().collect();
        let mut specs = tool_specs(&loaded);
        specs.insert(1, tool_search_spec());
        specs
    } else {
        tool_specs(&self.mcp_tools)
    };
    if self.edit_tool_on() {
        self.tools.insert(1, edit_spec(self.parts.config.edit_tool_append_hint));
    }
    if let Some(memory) = self.memory.as_ref().filter(|_| self.parts.config.action_format == ActionFormat::Tools) {
        self.tools.extend(memory_tool_specs(&memory.config));
    }
    let claude_reply = ...;
    if let Some(bash) = self.tools.first_mut().filter(|t| t.name == "bash" && claude_reply) {
        bash.description = claude_bash_description(...);
    }
    self.compaction.tools_tokens = estimate_tools_tokens(&self.tools);
}
```

It runs from `Agent::new` (`AS:273`), `refresh_mcp` (`:339`), `load_tools` (`:561`). The result is
sent as `self.parts.provider.complete(&self.messages, &self.tools)` at `AS:1220`. There is no other
place that builds the request tool list. The order is:

1. `bash`: `tool_specs` (`AS:2214`) always makes it element 0.
2. `edit`: inserted at index 1 when `edit_tool_on()` (`AS:305`: `config.edit_tool && action_format == Tools && environment.kind == "local"`).
3. `tool_search`: inserted at index 1 (before `edit`) when `deferred`.
4. The MCP tools, `mcp__<server>__<tool>` (all of them, or only the loaded ones when deferred).
5. `recall` and `remember`: appended from `memory_tool_specs` (`services/memory/session.rs:325`) when a memory session is open and the `recall_tool` and `remember_tool` settings are on.

The parse side uses a second list, `callable_tools()` (`AS:578-590`), of `McpTool` values with
`server: "umbra"` for the built in tools:

```rust
fn callable_tools(&self) -> Vec<McpTool> {
    let mut tools = self.mcp_tools.clone();
    if self.deferred { tools.push(tool_search_tool()); }
    if self.edit_tool_on() { tools.push(edit_tool()); }
    if let Some(memory) = &self.memory {
        tools.extend(memory_tool_specs(&memory.config).into_iter().map(|spec| McpTool { server: BUILTIN_SERVER.into(), name: spec.name, description: String::new(), input_schema: json!({}) }));
    }
    tools
}
```

(Condensed. The code is at `AS:578-590`.) A call to a name that is in neither list is a format error
`Unknown tool '{name}'.` (`action_parser.rs:92`). `bash` is the exception: `parse_tool_actions`
accepts `call.name == "bash"` without looking at any list (`action_parser.rs:84`), so a child cannot
be stopped from calling `bash` by leaving it out of `tools`.

`BUILTIN_SERVER` is `"umbra"` (`tool_search_service.rs:17`).

### `bash` definition (`AS:2214-2223`, `tool_specs`)

```rust
pub fn tool_specs(mcp_tools: &[McpTool]) -> Vec<ToolSpec> {
    let bash = ToolSpec {
        name: "bash".into(),
        description: "Execute a bash command".into(),
        input_schema: json!({ "type": "object", "properties": { "command": { "type": "string", "description": "The bash command to execute" }, "timeout": { "type": "integer", "description": "Seconds to allow the command before it is stopped. Optional; give more for a slow build or test run" } }, "required": ["command"] }),
    };
    let mut specs = vec![bash];
    specs.extend(mcp_tools.iter().map(|t| ToolSpec { name: t.qualified_name(), description: format!("[MCP server {}] {}", t.server, t.description), input_schema: t.input_schema.clone() }));
    specs
}
```

For the Anthropic provider in the reply style, `rebuild_tools` replaces the description with
`claude_bash_description(persistent)` (`AS:2207-2210`), a paragraph that begins
`Runs one bash command in the working directory and returns its output and return code.`

`ToolSpec` (`services/providers/mod.rs:24-29`):

```rust
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}
```

### `edit` definition (`services/edit_tool_service.rs:44-67`)

```rust
const EDIT_DESCRIPTION: &str = "Replace text in an existing file. old_text must match the file exactly, including indentation, and match only once unless replace_all is true. The file keeps its line endings and encoding, and nothing outside the match changes. Use this for changes to existing files; create new files with bash.";

pub fn edit_spec(append_hint: bool) -> ToolSpec {
    ToolSpec {
        name: EDIT_TOOL_NAME.into(),
        description: if append_hint { EDIT_DESCRIPTION_APPEND } else { EDIT_DESCRIPTION }.into(),
        input_schema: json!({
            "type": "object",
            "properties": {
                "path": { "type": "string", "description": "The file, relative to the working directory or absolute" },
                "old_text": { "type": "string", "description": "The exact text to replace" },
                "new_text": { "type": "string", "description": "The text to put in its place" },
                "replace_all": { "type": "boolean", "description": "Replace every match instead of requiring exactly one" }
            },
            "required": ["path", "old_text", "new_text"]
        }),
    }
}
```

`tool_search` definition (`tool_search_service.rs:29-42`), for comparison of size:

```rust
description: "Loads the definitions of deferred MCP tools so they can be called. The system prompt lists the deferred tools by name. Pass `select:<name>,<name>` to load tools by their exact names, or keywords to find tools whose name or description match. The tools found are loaded and can be called by name from the next reply.".into(),
input_schema: json!({ "type": "object", "properties": { "query": { "type": "string", "description": "`select:<name>,<name>` for exact names, or keywords" }, "max_results": { "type": "integer", "description": "The most tools a keyword search loads (default 5)" } }, "required": ["query"] }),
```

A built in tool definition is one function returning a `ToolSpec`, a description of one to three
sentences, and a flat object schema with a `required` list.

### From a tool call to an `Action`

`models/action.rs:8-23`:

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Action {
    /// A shell command run in the environment.
    Bash {
        command: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_call_id: Option<String>,
        /// Seconds the model asked this command to be allowed, within the configured maximum.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        timeout: Option<u64>,
    },
    /// A call to a tool on an MCP server.
    Mcp { server: String, tool: String, arguments: Value, #[serde(default, skip_serializing_if = "Option::is_none")] tool_call_id: Option<String> },
}
```

There are two kinds. Every built in tool other than `bash` is an `Action::Mcp` with
`server == "umbra"`. `parse_tool_actions` (`action_parser.rs:72-96`) builds them:

```rust
pub fn parse_tool_actions(response: &ModelResponse, mcp_tools: &[McpTool]) -> Result<Vec<Action>, String>
```

For each `ToolCall { id, name, arguments }`: `name == "bash"` gives `Action::Bash` (needs a string
`command`, optional integer `timeout`); otherwise `mcp_tools.iter().find(|t| t.qualified_name() == call.name || (t.server == BUILTIN_SERVER && t.name == call.name))` (line 89) gives
`Action::Mcp { server: tool.server.clone(), tool: tool.name.clone(), arguments: call.arguments.clone(), tool_call_id: id }`;
anything else pushes `Unknown tool '{name}'.`. Any error rejects the whole reply (line 95).
Text mode: `parse_text_action` (`action_parser.rs:102`) reads one block, and
`parse_mcp_block` (line 125 matches the same `BUILTIN_SERVER` rule).

### Where each kind is executed

`execute_untimed`, `AS:1832-1859`. The match arms in order:

```rust
if let Some(refusal) = self.plan_refusal(action) { return refusal; }
match action {
    Action::Bash { command, timeout, .. } => { ... self.run_guarded(command, *timeout) ... }
    Action::Mcp { server, tool, arguments, .. } if is_tool_search(server, tool) => self.run_tool_search(arguments),
    Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) && self.edit_writes_hook_config(arguments) => Observation::failed("", "This file defines hooks ..."),
    Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) => run_edit(&self.parts.cwd, arguments),
    Action::Mcp { server, tool, arguments, .. } if server == BUILTIN_SERVER && (tool == "recall" || tool == "remember") => self.run_memory_tool(tool, arguments),
    Action::Mcp { server, tool, arguments, .. } => { let observation = self.parts.mcp.call(server, tool, arguments.clone()); self.load_tools(vec![mcp_name(server, tool)], true); observation }
}
```

A `task` call with no arm of its own falls into the last arm and is sent to
`self.parts.mcp.call("umbra", "task", ..)`, which returns
`MCP server 'umbra' is not connected` (`mcp/mod.rs:286`).

### Everything to touch to add a built in tool named `task`

Every place that names `edit` or `tool_search` as a built in tool (found with a search of `src/`).
Items marked required fail without a change. Items marked decision need a choice.

| File and line | What is there | For `task` |
|---|---|---|
| `src/services/tool_search_service.rs:14-25` | `TOOL_SEARCH_NAME`, `tool_search_tool()`, `is_tool_search()` | Model for a new `task_tool_service.rs`: `TASK_TOOL_NAME`, `task_tool() -> McpTool`, `task_spec() -> ToolSpec`, `is_task(server, tool)`. Register the module in `src/services/mod.rs`. Required. |
| `src/services/edit_tool_service.rs:20-67` | Same set for `edit` | Same. |
| `AS:305-308` `edit_tool_on` | Gate on a setting, `action_format == Tools`, local environment | A `task_tool_on()` gate. Required. |
| `AS:279-301` `rebuild_tools` | Inserts `edit_spec` at `:291`, `tool_search_spec` at `:285`, extends memory specs at `:294` | Add the `task` spec. Keep `bash` at index 0 (`tool_specs(..)[1..]` is used at `AS:257` and `AS:336`). Required. |
| `AS:578-590` `callable_tools` | Pushes `tool_search_tool()` `:581`, `edit_tool()` `:584`, memory tools `:587` | Push `task_tool()`. Required, or the reply is a format error. |
| `AS:1832-1859` `execute_untimed` | Arms for `is_tool_search` `:1847`, `is_edit` `:1848-1849`, recall and remember `:1850` | Add `Action::Mcp { server, tool, arguments, .. } if is_task(server, tool) => self.run_task(arguments)`. Must come before the last arm. Required. |
| `AS:1690-1699` `plan_refusal` | Refuses `Action::Bash` and `is_edit` while planning | Decision: refuse `task` while planning, or run the child read only. |
| `AS:1778-1782` in `execute_actions` | `changes_files = is_bash \|\| matches!(action, Action::Mcp { server, tool, .. } if is_edit(server, tool))` decides whether `finish_check.before_command`/`after_command` run | Decision: a child that can write should count (section 13, item on the finish check). |
| `AS:1955` and `AS:2371` `is_edit_action` | Sets `changed_in_turn` after a successful edit | Decision. |
| `AS:2463-2469` `changes_code` | Reads `arguments["path"]` of an edit to set `finish_check.note_code_change` | Decision. |
| `AS:594-613` `restore_loaded_tools` | Replays `is_tool_search` calls of a resumed history | Not needed for `task`. |
| `AS:1997-2019` `template_vars` | `vars["edit_tool"] = json!(self.edit_tool_on())` for `system.jinja:48` | Add a `task_tool` var if the system prompt should describe it (the prompt names `edit` at `system.jinja:48` and `tool_search` at `:180`). Strict undefined mode means every var the template uses must exist (`prompt_service.rs:70`). |
| `src/services/agent_hooks.rs:34` `action_subject` | `edit` maps to tool name `"edit"` with a path; every other built in maps to `mcp__{server}__{tool}` | `task` becomes `mcp__umbra__task` with no change. Hook matchers (`hooks/matcher.rs:51`) test `tool.is_match("edit")` for commands that wrote. |
| `src/services/agent_hooks.rs:310` `hook_extra` | Adds `extra["edit_path"]` | Not needed. |
| `src/services/telemetry/features.rs:20,53-59` | `TOOLS: &[&str] = &["bash", "edit", "tool_search", "recall", "remember", "mcp"]` and `tool(action)` | `task` would be counted as `"mcp"` unless added to `TOOLS` and `tool()`. The list is fixed for privacy, so changing it needs the privacy page (`docs/privacy.md`) and its test updated. |
| `src/services/action_parser.rs:89,125` | Looks up built in tools by `BUILTIN_SERVER` | No change. The `task` tool is found because it is in `callable_tools()`. |
| `src/models/config.rs` (`edit_tool` at `:106`, default at `:250`) and `src/models/settings_schema.rs:195` | A setting that turns the tool on, plus a schema row (a test fails when a config key has no row, `architecture.md:335`) | New settings for `task` (on or off, child step limit, child model). Required for any new key. |
| `src/templates/system.jinja:48`, `:180` | Prose that names `edit` and `tool_search` | Add a line about `task` if wanted. |
| `src/services/memory/session.rs:325-336` | `memory_tool_specs(&MemoryConfig) -> Vec<ToolSpec>`, the model for a tool offered by a setting | Reference only. |
| Docs | `docs/how-it-works.md:114-125` (the tools table), `docs/configuration.md`, `docs/privacy.md`, `docs/hooks.md`, and `sites/umbra/src/data/umbraDocumentation.ts` in the sites repository (`AGENTS.md` rule) | Required by the repository's documentation rule. |
| UI | `terminal_events.rs:26-31` `run_kind` shows any `Action::Mcp` as `RunKind::Mcp { server, tool, args }`. `interaction_service.rs:371-383` `show_action` prints `→ umbra.task {args}`. | Works with no change. A nested display needs new code. |

Nothing else matches `edit` or `tool_search` as a built in tool name. (`AS:1614` `"edit"` is the
`/plan edit` command and `run_service.rs:907` is plan related.)

---

## 4. Several tool calls in one reply

**In order, one after the other, on one thread.** `execute_actions` (`AS:1765-1814`):

```rust
fn execute_actions(&mut self, actions: &[Action]) -> Result<Step> {
    let mut outputs = Vec::new();
    let mut submitted = None;
    let mut reply = self.reply_hooks.take().unwrap_or_default();
    let hooked = !self.parts.hooks.is_empty();
    for (index, action) in actions.iter().enumerate() {
        self.parts.events.action_started(index, action);
        if let Some(denied) = reply.denied.get_mut(index).and_then(Option::take) { ... outputs.push(denied); continue; }
        ...
        let mut observation = self.execute(action);
        ...
        outputs.push(observation);
        if submitted.is_some() || interrupt::is_pending() {
            break;
        }
    }
    let interrupted = submitted.is_none() && interrupt::take();
    ...
    self.push_observations(actions, &outputs, interrupted.then_some(NOT_RUN_INTERRUPTED))?;
    ...
}
```

There is no parallel execution. The system prompt tells the model it may send several calls "as
several tool calls in one reply" (`batch_commands`, `AS:2007`, `REPEAT_NOTICE` at `AS:2376`), but they
run serially.

What happens when a call fails or is refused:

| Case | Effect on the later calls | Where |
|---|---|---|
| A command exits non zero, or an MCP call returns an error | Nothing. The next call runs. Only `submitted.is_some()` or a pending interrupt stops the loop. | `AS:1801` |
| The reply has an unknown tool name, a bash call with no `command`, or arguments that are not an object | No call runs. The reply is a format error, the bad reply is not kept, and the error is a user message. Three in a row end the run. | `action_parser.rs:78-95`, `AS:1735-1745` |
| The person rejects the reply at the confirm prompt | All calls in the reply are not run. Each gets `Observation::failed("", reason)`. The decision covers the whole reply. | `AS:1072-1075`, `:1912-1924` |
| A `pre_tool_use` hook denies one call | Only that call is skipped, with an observation from `denied_text(name, reason, others)`. The others run. | `agent_hooks.rs:118`, `AS:1772-1777` |
| Plan guard refuses a call | Only that call. The refusal is that call's observation. | `AS:1833-1835` |
| Workspace guard refuses a bash call | Only that call. | `AS:1888-1896` |
| A bash call prints the submit sentinel as its first line and exits 0 (`submitted`) | The loop breaks. Later calls have no output, so `push_observations` gives each `Observation::failed("", "action was not executed")`. The turn ends `Submitted`. Only bash calls are checked for the sentinel (`AS:1790`). | `AS:1790-1792`, `:1919-1923` |
| Ctrl+C during a call | The running call is stopped by the environment, the loop breaks, later calls get `NOT_RUN_INTERRUPTED`, and `interrupted()` runs. | `AS:1801-1811` |

Each result message is appended by `push_observations` (`AS:1912-1969`) after all actions have run,
one `Message` for each action, in the order of the actions:

```rust
let message = match action.tool_call_id() {
    Some(id) => Message::tool(id, content),
    None => Message::user(content),
};
...
self.messages.push(message.with_images(observation.images.clone()).with_extra(extra));
```

Tool mode gives `Role::Tool` with `tool_call_id`. Text mode has no call id, so the result is a user
message. **Important for a forked child:** while `execute` runs action k, `self.messages` ends with
the assistant message holding every tool call of the reply, and none of the results exist yet
(they are appended after the loop). A copy of `self.messages` taken inside the `task` arm therefore
ends with unanswered tool calls, which Anthropic refuses. `session_service::repair_history`
(`src/services/session_service.rs:167`, `pub fn repair_history(messages: &mut Vec<Message>) -> usize`)
already adds a "not run" result for each unanswered tool call, with text
`NOT_RUN_SESSION_ENDED = "This action was not run: the session ended before it finished."`. A fork
could call it, but that text is wrong for this case, and the `task` call itself needs a real
placeholder.

---

## 5. Observations

### The object

`Observation` (`models/action.rs:44-81`) has `output`, `returncode`, `exception_info`, `images`,
`started_at`, `duration_ms`, `output_file`, `blocked_path`, `cwd`, `changed`, and two `#[serde(skip)]`
fields `new_text` and `added_test_names`. `Observation::failed(output, error)` gives returncode -1
and `exception_info = error` (`:87-89`).

`push_observations` renders each observation with `render_observation(&self.templates.observation,
&vars, &observation)` (`AS:1926`, `prompt_service.rs:82-86`), which sets `vars["output"] =
json!(observation)` and renders the template. The tool mode template is
`src/templates/observation_tools.jinja`:

```jinja
{%- set limit = output_limit if output_limit is defined else 10000 -%}
{%- set half = limit // 2 -%}
{%- if output.output | length < limit -%}
{
  "returncode": {{ output.returncode }},
  "output": {{ output.output | tojson }}
  {%- if output.cwd is defined and output.cwd %},
  "cwd": {{ output.cwd | tojson }}{% endif %}
  {%- if output.changed is defined and output.changed %},
  "changed": {{ output.changed | tojson }}{% endif %}
  {%- if output.exception_info %}, "exception_info": {{ output.exception_info | tojson }}{% endif %}
  {%- if output.output_file is defined and output.output_file %}, "full_output_file": {{ output.output_file | tojson }}, "note": "Lines over 2000 characters were cut above. The whole output is in full_output_file: search it with grep -n or read a part with sed -n instead of running the command again."{% endif %}
}
{%- else -%}
{
  "returncode": {{ output.returncode }},
  "output_head": {{ output.output[:half] | tojson }},
  "output_tail": {{ output.output[-half:] | tojson }},
  "elided_chars": {{ output.output | length - 2 * half }},
  "warning": "Output too long."
  ...
  {%- if output.output_file is defined and output.output_file %}, "full_output_file": {{ output.output_file | tojson }}, "note": "The whole output is in full_output_file: search it with grep -n or read a part with sed -n instead of running the command again."{% endif %}
}
{%- endif -%}
```

JSON fields of a result: `returncode`, `output` (or `output_head`, `output_tail`, `elided_chars`,
`warning`), `cwd`, `changed`, `exception_info`, `full_output_file`, `note`. Text mode uses
`observation_text.jinja` with `<returncode>`, `<output>` or `<output_head>`, `<elided_chars>`,
`<output_tail>`, `<exception>`, `<full_output_file>`, `<note>`. `Templates::resolve`
(`prompt_service.rs:50-63`) picks one. Images of an observation are not in the text. They go on the
message with `.with_images(observation.images.clone())` (`AS:1965`).

After rendering, `push_observations` also applies, in this order: `compact_empty` for an empty
success (`AS:1927`), hook text appended (`:1929-1932`), `REPEAT_NOTICE` (`:1933`), and fills the
message `extra` (`:1939-1954`): `raw_output`, `returncode`, `exception_info`, `timestamp`,
`started_at`, `duration_ms`, and when present `output_file`, `blocked_path`, `cwd`, `changed`.

A `task` result, if returned as an `Observation { output: final_reply, returncode: 0, .. }`, is
rendered by the same template: it comes back to the parent model as
`{"returncode": 0, "output": "<child reply>"}`, and a reply of `output_limit` characters or more is
cut to a head and tail. A child reply is prose, so the cut would apply to a long report.

### Where the output limit is applied

The limit is applied inside the template, by the `output.output | length < limit` test. `limit` is
the template variable `output_limit`. It comes from `environment.template_vars()`
(`environment/local.rs:149`: `"output_limit": self.config.output_limit_chars.unwrap_or(10_000)`),
merged into `vars` at `run_service.rs:735`. `resolve_output_limit` (`models/config.rs:227`) sets
`output_limit_chars` to 20,000 for the Anthropic provider and 10,000 otherwise, called at
`run_service.rs:728`. Each agent clones `parts.vars`, so a child that clones the parent's `vars`
gets the same limit.

### The spill to a file and the `full_output_file` note

`output_spill` (default false, `models/config.rs:141,259`) turns on the file. `push_observations`
(`AS:1916`):

```rust
Some(observation) if self.parts.config.output_spill => spill_long_output(observation.clone(), &outputs_dir(&self.parts.trajectory_path), self.messages.len() as u32),
```

`src/services/output_spill_service.rs:31-42`:

```rust
pub fn spill_long_output(mut observation: Observation, dir: &Path, number: u32) -> Observation {
    if observation.output.chars().count() <= SPILL_CHARS {
        return observation;
    }
    let file = dir.join(format!("{number}.txt"));
    let written = std::fs::create_dir_all(dir).and_then(|_| std::fs::write(&file, &observation.output));
    if written.is_ok() {
        observation.output_file = Some(file.to_string_lossy().replace('\\', "/"));
    }
    observation.output = cut_long_lines(&observation.output, MAX_LINE_CHARS);
    observation
}
```

`SPILL_CHARS = 10_000` and `MAX_LINE_CHARS = 2_000` (`:13`, `:16`).
`outputs_dir(trajectory)` is `trajectory.with_extension("outputs")` (`:20-22`). The note text is in
the template lines quoted above (two variants). The file name is the message count, so a child that
shared the parent's `trajectory_path` would write into the same `.outputs` folder, and could
overwrite a parent file when the message counts coincide.

---

## 6. Limits and stats

### Limits

`step` calls `check_limits` at `AS:1026` after `add_queued_messages`, before compaction and before the
model call. `AS:1158-1177`:

```rust
fn check_limits(&mut self) -> Option<Step> {
    let config = &self.parts.config;
    let limit = config.wall_time_limit_seconds;
    if limit > 0 && self.started.elapsed().as_secs() >= limit {
        return Some(Step::Exit("TimeExceeded".into(), String::new()));
    }
    let steps_hit = config.step_limit > 0 && self.stats.api_calls - self.baseline.0 >= config.step_limit;
    let cost_hit = config.cost_limit > 0.0 && self.stats.instance_cost - self.baseline.1 >= config.cost_limit;
    if !steps_hit && !cost_hit {
        return None;
    }
    match self.parts.interaction.raise_limits(config.step_limit, config.cost_limit) {
        Some((steps, cost)) => { ...raise... self.check_limits() }
        None => Some(Step::Exit("LimitsExceeded".into(), String::new())),
    }
}
```

- Settings: `step_limit: u32`, `cost_limit: f64`, `wall_time_limit_seconds: u64` (`models/config.rs:66-68`), all default 0, which means no limit.
- `self.started` is set in `Agent::new` (`AS:272`) and reset by `start_turn_limits` (`AS:787-791`), which also sets `baseline` and `format_errors = 0`. The wall limit counts from `started`. The step and cost limits count from `baseline`.
- A child has its own `Agent` and its own `stats`, so a child config with `step_limit = N` limits the child's `api_calls`. The parent's limits do not see the child's calls or cost unless the `task` code adds them to the parent's `stats` (`self.stats.instance_cost += ...`).
- `raise_limits` (`interaction_service.rs:180`) returns `None` when `!self.interactive`, so a non interactive child ends with `LimitsExceeded`. An interactive child would ask the person at the terminal.
- The wall time check is only at the top of a step. A running command is bounded by `environment.timeout`/`max_timeout`, not by this limit.
- `max_consecutive_format_errors` (default 3) ends a run in `format_error` (`AS:1740-1743`).

### Stats struct (`models/trajectory.rs:11-24`, verbatim)

```rust
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ModelStats {
    pub instance_cost: f64,
    pub api_calls: u32,
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// How many times the history was compacted.
    pub compactions: u32,
    /// The part of `input_tokens` the server read from its prompt cache.
    pub cache_read_tokens: u64,
    /// The part of `output_tokens` the model spent reasoning.
    pub reasoning_tokens: u64,
}
```

### Where each model call adds to it

- `api_calls`: `self.stats.api_calls += 1;` at `AS:1034`, before `call_model`. It counts the attempt, not the retries inside the provider. The summary call of a compaction is not counted here.
- `instance_cost`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `reasoning_tokens`: `record_usage`, `AS:1469-1475`:

```rust
fn record_usage(&mut self, response: &ModelResponse) {
    self.stats.instance_cost += response.cost;
    self.stats.input_tokens += response.usage.input_tokens + response.usage.cache_read_tokens + response.usage.cache_write_tokens;
    self.stats.output_tokens += response.usage.output_tokens;
    self.stats.cache_read_tokens += response.usage.cache_read_tokens;
    self.stats.reasoning_tokens += response.usage.reasoning_tokens;
}
```

  Called at `AS:1041` after the main call and at `AS:1389` after a summary call. A cut reply (`resend_after_cut`) is also recorded because `record_usage` runs before the finish reason check.
- `compactions`: `self.stats.compactions += 1` at `AS:1351` (mask) and `AS:1401` (summary).
- `instance_cost` also gets the title request cost (`AS:700`).
- Nothing in the loop adds the cost of the memory extract pass or of hooks.

`ModelResponse.usage` is `Usage { input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens }` and `cost: f64` (`models/model_response.rs`). The `Agent` has no public `stats()`. The parent can read the child's totals only from `RunResult.stats` (returned by `run`), so a child driven with `run_turn` needs a new accessor.

---

## 7. Compaction hooks in the loop

Where the loop estimates and compacts, in `step`:

- `self.compact_if_needed();` at `AS:1029`, after `check_limits`, before the model call.
- On a provider context overflow: `call_model_compacting` (`AS:1191-1202`) runs `compact_by_summary(CompactionReason::Overflow, "")` once and calls the model again.
- `/compact` typed while the agent works: `add_queued_messages` (`AS:1093-1096`); at the comment prompt after Ctrl+C (`AS:1130-1132`); `umbra session compact` through `apply_control_requests` (`AS:378`); `idle_command` (`AS:916-918`). A child that is not interactive never reaches these.

`compact_if_needed` (`AS:1253-1271`):

```rust
fn compact_if_needed(&mut self) {
    if !self.parts.config.compaction.enabled { return; }
    let window = self.context_window();
    let budget = budget_for(&self.parts.config.compaction, window);
    mark_kept_first(&mut self.messages, &budget);
    if self.request_estimate() < budget.trigger { return; }
    let (_, reclaim) = plan_mask(&self.messages, &budget, self.parts.config.compaction.mask_min_chars);
    if self.on_claude() && self.request_estimate().saturating_sub(reclaim) > budget.target && self.summary_worth_trying(&budget, window) && self.compact_by_summary_noting_failure() {
        return;
    }
    self.compact_by_masking(CompactionReason::Threshold);
    if self.request_estimate() > budget.target && self.summary_worth_trying(&budget, window) {
        self.compact_by_summary_noting_failure();
    }
}
```

| Function | Signature | Lines |
|---|---|---|
| estimate | `fn request_estimate(&self) -> u64` (calls `estimate_request_tokens(&self.messages, self.compaction.tools_tokens, self.compaction.reported)`) | `AS:1238-1240` |
| window | `fn context_window(&mut self) -> u64` | `AS:1228-1235` |
| mask pass | `fn compact_by_masking(&mut self, reason: CompactionReason)` | `AS:1337-1354` |
| summary pass | `fn compact_by_summary(&mut self, reason: CompactionReason, focus: &str) -> bool` | `AS:1360-1405` |
| summary guard | `fn summary_worth_trying(&mut self, budget: &Budget, window: u64) -> bool` | `AS:1277-1289` |
| summary with failure memory | `fn compact_by_summary_noting_failure(&mut self) -> bool` | `AS:1293-1300` |

In `compaction_service.rs`: `budget_for` (`:40`), `resolve_window` (`:58`), `estimate_request_tokens`
(`:110`), `plan_mask` (`:161`), `mark_kept_first` (`:224`), `apply_mask` (`:256`), `find_cut` (`:287`),
`summarizable_tokens` (`:309`), `summarize` (`:354`), `mask_record` (`:403`), `summary_record` (`:412`).

State compaction keeps on the agent:

- `self.compaction: CompactionState` with `window`, `reported` (set in `call_model_once`, `AS:1223`, cleared after a compaction, a provider switch, or a tool change), `tools_tokens` (set in `rebuild_tools`), `records` (the `CompactionRecord` list written to `info.compactions`), `stuck_warned`, `summary_failed_at`.
- `self.stats.compactions`.
- Marks written into the messages themselves: `mark_kept_first` writes `KEPT_FIRST_END_KEY` into message `extra` (`compaction_service.rs:190,224`), and `apply_mask` replaces output content with a placeholder and moves images to `extra.masked_images`.
- The summary pass replaces `self.messages` with `outcome.history` (`AS:1390`), sets `self.parts.session.summary` (`:1396`), and when a plan is Ready or Executing pushes the plan again through `plan_service::after_compaction` (`:1391-1393`).
- `index_before_compaction` (`AS:2144-2154`) saves and indexes into memory first, when memory is on.
- Hooks: `pre_compact_hooks` and `post_compact_hooks` (section 10).

The summary call goes through `self.parts.provider` with `set_reply_kind(ReplyKind::Summary)` and the same `self.tools` (`AS:1380-1381`), so it uses the child's own provider if the child is a separate `Agent`.

---

## 8. Interrupts

### The flag

`src/utils/interrupt.rs`:

```rust
static PENDING: AtomicBool = AtomicBool::new(false);
static PRESSES: AtomicU32 = AtomicU32::new(0);
thread_local! { static THREAD_FLAG: RefCell<Option<Arc<AtomicBool>>> = const { RefCell::new(None) }; }

pub fn set_thread_flag(flag: Arc<AtomicBool>)
pub fn is_pending() -> bool        // PENDING || this thread's flag
pub fn take() -> bool              // clears both, resets PRESSES, returns whether there was one
pub fn sleep(duration: Duration) -> bool
```

`install()` (`:52`) is called once from `run_task` (`run_service.rs:167`). The `ctrlc` handler
`on_press` (`:76-84`) sets `PENDING` and counts presses. A third press without a `take()` in between
calls `std::process::exit(130)`. The flag is process wide, so a child on the same thread sees it.
ACP gives each session thread its own flag (`acp/session.rs:76`, `interrupt::set_thread_flag`),
which is how it cancels one session only.

### Who polls it (every 100 ms, `interrupt::POLL`)

| Place | What stops |
|---|---|
| `utils/process.rs:123-130` `wait_for_exit` | A running command. The environment then kills the process group (`Ending::Interrupted`). |
| `utils/http.rs:88-97` `wait_for` | The model call. The request runs on a worker thread and is abandoned. The provider returns an error with `interrupted` set. |
| `services/providers/mod.rs:269` | The retry backoff sleep. |
| `services/mcp/stdio.rs:76-81`, `mcp/client.rs:114` | A stdio MCP call. |
| `utils/console.rs:516-533` `wait_for_line` | Every prompt (`take()` is used here). |
| `services/hooks/persistent.rs:57` | A persistent hook read. |

### What the loop does after an interrupt

- Top of `step` (`AS:1004-1006`) and after compaction (`AS:1030-1032`): `if interrupt::take() { return self.interrupted(); }`.
- The model call failed: `Err(_) if interrupt::take() => return self.interrupted()` (`AS:1038`).
- During actions: `execute_actions` breaks on `interrupt::is_pending()` (`AS:1801`), then `let interrupted = submitted.is_none() && interrupt::take();` (`AS:1805`), pushes results for every call (the remaining ones with `NOT_RUN_INTERRUPTED`), and returns `self.interrupted()`. Every tool call gets a result, so the history stays valid.
- At the confirm prompt: `Decision::Interrupted` (`AS:1076-1079`), same handling.

`interrupted()` (`AS:1120-1140`): saves, then if `!self.parts.interaction.interactive` returns
`Step::Exit(INTERRUPTED_STATUS.into(), String::new())` (`INTERRUPTED_STATUS = "Interrupted"`). When
interactive it loops on `self.parts.interaction.comment_prompt()` (`interaction_service.rs:191`):
`Comment::Quit` ends the run, `Comment::Compact` compacts and asks again, `Comment::Text(text)`
pushes `Message::user(format!("Interrupted by user: {text}"))` with
`extra.interrupt_type = "UserInterruption"` and returns `Step::Continue`.

Consequences for a child:

1. `interrupt::take()` clears `PENDING`. When the child's `interrupted()` consumes the press, the parent's `execute_actions` checks `interrupt::is_pending()` after the `task` action returns (`AS:1801`) and finds it false. The parent would run the next calls of its reply. There is no non test function that sets the flag (`interrupt::trigger` is `#[cfg(test)]`, `:102`). A new `interrupt::raise()` is needed, called when the child ends with `Interrupted`.
2. An interactive child would show the comment prompt itself and send the person's comment to the child. A child run with `interactive == false` returns `Interrupted` at once, which is the behavior wanted.

### Steering

Text typed while the agent works is read by one stdin thread (`console::start_reading_stdin`,
`utils/console.rs:455`, started in `Agent::run` at `AS:641-643`) into a channel. At the top of every
step `add_queued_messages` (`AS:1086-1115`) takes the lines with `console::take_queued_lines()`
(`console.rs:462`) and for each: a normal line becomes
`Message::user("The user sent this message while you were working: {text}")` with
`extra.interrupt_type = "UserMessage"` (`queued_message`, `AS:2253-2255`); `/compact` compacts;
`/quit` sets `quit_requested`; other commands go to `running_command`. It returns at once when
`!self.parts.interaction.interactive` (`AS:1087`). So while a non interactive child runs, typed lines
stay in the channel until the parent's next step. The same function, called by an interactive child,
would deliver them to the child. The `/quit` flag is per agent (`quit_requested`), so `/quit` typed
during a child is seen by the parent after the child ends, and a running child does not stop for it.

`apply_ui_requests` (`AS:345-359`) calls `apply_control_requests` first, even when not interactive,
and only then returns when `!interactive`. It reads the process wide queues `live::take_requests()`
(`ui/live.rs:134`) and `control_service::take_requests()` (`control_service.rs:158`).

---

## 9. Confirm mode

### Path from an action to the prompt

In `step`, after the reply is parsed and the assistant message pushed (`AS:1052-1065`):

```rust
let decision = match self.hooks_before_tools(&mut actions) {
    Some((reply, decisions)) => {
        self.reply_hooks = Some(reply);
        self.confirm_with_hooks(&actions, &decisions)
    }
    None => match self.parts.events.confirm(&actions) {
        Some(decision) => decision,
        None => self.parts.interaction.confirm(&actions),
    },
};
```

1. `pre_tool_use` hooks may allow, deny or force a prompt (`agent_hooks.rs:139-157`, `confirm_with_hooks`).
2. `self.parts.events.confirm(&actions)` (`agent_events.rs`, default returns `None`). ACP implements it (`acp/events.rs:239-258`) and asks the editor.
3. `Interaction::confirm`, `interaction_service.rs:91-119`:

```rust
pub fn confirm(&mut self, actions: &[Action]) -> Decision {
    if self.mode == Mode::Refuse {
        return refuse_unless_whitelisted(actions, |action| self.is_whitelisted(action));
    }
    if self.mode != Mode::Confirm || !self.interactive || actions.iter().all(|a| self.is_whitelisted(a)) {
        return Decision::Run;
    }
    loop {
        show_pending(actions);
        let answer = match prompt_line("Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not: ") { ... };
        match answer.trim() {
            "" => return Decision::Run,
            "/y" => { self.mode = Mode::Yolo; return Decision::Run; }
            "/u" => { self.mode = Mode::Human; return Decision::Reject("Commands not executed. Switching to human mode".into()); }
            "/h" => print_help(),
            text => return Decision::Reject(format!("Commands not executed. The user rejected your commands with the following message: {text}")),
        }
    }
}
```

`Decision` (`interaction_service.rs:14-21`): `Run`, `Reject(String)`, `Interrupted`.

What the person can answer: Enter (run), `/y` (switch to yolo and run), `/u` (human mode, reject),
`/h` (help), any other text (reject with that text), Ctrl+C (`Interrupted`).

The whitelist (`is_whitelisted`, `:224-226`) matches only `Action::Bash`. Every `Action::Mcp`,
including `edit` and any new `task`, always asks in confirm mode. One prompt covers the whole reply.

### How a refusal reaches the model

`Decision::Reject(reason)` goes to `self.push_observations(&actions, &[], Some(&reason))` (`AS:1072-1075`).
With no outputs, each action gets `Observation::failed("", reason)` (`AS:1919-1923`), and
`events.action_not_run(index, action, reason)` is called. The model sees a normal result message
for each tool call, rendered by the observation template, with `returncode` -1 and
`exception_info` holding the reason. The turn continues (`Step::Continue`).

### Yolo, `--quiet`, no terminal

| Setting | Effect on confirmation |
|---|---|
| `Mode::Yolo` | `confirm` returns `Run` for everything. |
| `Mode::Refuse` | Refuses every action that is not a whitelisted bash command with `REFUSED_IN_REFUSE_MODE` (`models/config.rs:47`). Needs no terminal. |
| `Mode::Human` | The model is not called. `human_step` (`AS:1973`) asks the person for commands. |
| No terminal (`interactive == false`, stdin is not a terminal) | `confirm` returns `Run` with no question. `run_task` refuses to start unless the mode is `Yolo` or `Refuse` (`run_service.rs:189-191`). `raise_limits`, `follow_up_task`, `comment_prompt` also do nothing. `unattended = !interactive` (`interaction_service.rs:77`). ACP uses `Interaction::detached(mode)`: `interactive: false, unattended: false`, and asks through `events.confirm` instead. |
| `--quiet` (`set_quiet`, `utils/console.rs:14-25`) | Only silences output: `show_assistant`, `show_event`, `show_reply_text`, `show_user_text`, `show_turn_end` return at once when `is_quiet()`. It does not change confirmation. With a terminal and confirm mode, the prompt still appears. `--quiet` also turns off the fullscreen view (`run_service.rs:365`) and prints only the final output (`report`, `:778`). |

`vars["unattended"]` (set in `build_agent`, `run_service.rs:739`) selects the system prompt
wording for an unclear request (`system.jinja:11-15`): "nobody can answer a question in this run".

---

## 10. Hooks call sites

All hook functions are in `src/services/agent_hooks.rs` as `impl Agent`. The events are the nine of
`HookEvent` (`models/hook.rs:14-24`): `SessionStart`, `UserPromptSubmit`, `PreToolUse`,
`PostToolUse`, `PreCompact`, `PostCompact`, `Stop`, `Notification`, `SessionEnd`. Each function
returns at once when `self.parts.hooks.has(event)` is false.

| `agent_hooks.rs` function (line) | Called at (`AS`) | Event it fires |
|---|---|---|
| `session_start_hooks(source)` (`:265`) | `:720` (`open_new_typed`, `"new"`), `:752` (`open_resumed`, `"resume"`) | `session_start` |
| `hooked_prompt` (`:286`), calls `prompt_hooks` (`:319`) | `:721` (new task), `:775` (`add_task_typed`), `:1107` (queued line) | `user_prompt_submit` |
| `hooks.start_turn()` (`hooks/mod.rs:67`) | `:726`, `:780` | none, resets stop hook state |
| `hook_end_request` (`:410`) | `:1019` (top of `step`) | none, reads a hook's `end_session` answer, exit `HookEnded` |
| `hooks_before_tools` (`:101`) | `:1056` | `pre_tool_use` for each action |
| `confirm_with_hooks` (`:139`), calls `notify_approval` (`:160`) | `:1059` | `notification` with kind `approval`, when a prompt will open |
| `hooks_after_tool` (`:174`) | `:1785` (in `execute_actions`, when `hooked`) | `post_tool_use`, also `note_tool_ran` |
| `check_hook_config_changes` (`:428`) | `:1787` (after a bash call) | none, notice that a hook file changed |
| `edit_writes_hook_config` (`:419`) | `:1848` (the `edit` arm) | none, refuses an edit of a hook file |
| `hook_text_for` (`:204`), `hook_extra` (`:306`) | `:1929`, `:1953` (`push_observations`) | none, adds hook text and records to the result |
| `stop_hooks_hold_turn` (`:216`) | `:1508` (`reply_ends_turn`, after the turn checks) | `stop` |
| `pre_compact_hooks` (`:354`) | `:1342` (mask), `:1368` (summary) | `pre_compact` |
| `post_compact_hooks` (`:371`) | `:1352`, `:1402` | `post_compact` |
| `turn_end_hooks` (`:390`) | `:652` (in `run`, after each turn) | `notification` with kind `turn_end`, terminal only |
| `session_end_hooks` (`:400`) | `:837` (in `close`) | `session_end`, then `hooks.close()` stops persistent hooks |
| `with_hook_context` (`:340`) | `:723`, `:777`, `:1112` | none, appends context to a user message |

A `task` action reaches `pre_tool_use` and `post_tool_use` as tool name `mcp__umbra__task`
(`action_subject`, `agent_hooks.rs:35`) with `action_input` equal to the arguments. The hooks
state (`set_state(mode, model)`, `sync_hook_state`, `:440`) is per `HookRunner`.

---

## 11. Turn end checks

Both checks are in `FinishCheck` (`finish_check_service.rs:61-111`) and are asked from
`reply_ends_turn`, `AS:1503-1507`:

```rust
if self.finish_check.should_ask() {
    self.messages.push(Message::user(self.finish_check.message()).with_extra(json!({ "interrupt_type": "FinishCheck" })));
    self.after_check = after_check_mode(&self.parts.config.requirement_check, &self.parts.config.requirement_check_thinking);
    return Step::Continue;
}
```

It runs before `stop_hooks_hold_turn` (`AS:1508`), and is skipped when planning (`AS:1500-1502`).
So the model gets the check message instead of ending, replies again, and the turn ends on the next
reply with no action (`asked` is then true).

### Construction (`AS:261-264`)

```rust
let requirements = parts.config.requirement_check == "message";
let short_turn = parts.config.requirement_check == "short";
let local_reply = parts.config.finish == Finish::Reply && parts.config.environment.kind == "local";
let finish_check = if short_turn { FinishCheck::short_turn(local_reply, parts.config.requirement_check_max_requests, parts.config.requirement_check_code_only).with_wording(&parts.config.requirement_check_wording) } else { FinishCheck::new((parts.config.finish_check || requirements) && local_reply, requirements) };
```

`requirement_check` `"auto"` is resolved first by `resolve_requirement_check` (`models/config.rs:199`):
`off` for the `anthropic` provider, `short` for others.

### Settings read

| Setting (`models/config.rs`) | Default | Role |
|---|---|---|
| `finish_check: bool` (`:74`) | `false` (`:244`) | The finish check. |
| `requirement_check: String` (`:81`) | `"auto"` (`:245`) | `off`, `prompt`, `message`, `short`, `auto`. |
| `requirement_check_max_requests: usize` (`:84`) | `10` | `short`: most model calls in the turn. |
| `requirement_check_wording: String` (`:95`) | `"changed_only"` | `short`: which text. |
| `requirement_check_thinking: String` (`:99`) | `"first_off"` | `short`: replies after the message think or not. |
| `requirement_check_code_only: bool` (`:102`) | `true` | `short`: needs a changed source file. |

### How it decides (`should_ask`, `finish_check_service.rs:244-254`)

```rust
pub fn should_ask(&mut self) -> bool {
    let allowed = match self.max_requests {
        Some(max) => self.requests <= max && (!self.code_only || self.code_changed),
        None => !self.requirements || self.listed,
    };
    if !self.enabled || self.asked || !self.changed || !allowed {
        return false;
    }
    self.asked = true;
    true
}
```

State is fed by: `start_turn(task)` (`AS:725`, `:779`) resets it and counts list items in the task
(`listed_items`, at least `MIN_LISTED_REQUIREMENTS = 5`); `count_request()` in `call_model_once`
(`AS:1219`); `before_command(cwd)` and `after_command(cwd)` around each bash or edit action
(`AS:1781`, `:1794`), which compare `tree_fingerprint(cwd)` (hash of path, size, mtime of up to
20,000 files, skipping `.git`, `node_modules`, `target`, `__pycache__`, `.venv`, `.umbra`);
`note_code_change` (`AS:1959`); `note_code_created` (`AS:1962`); `note_test_names` (`AS:1964`).
`enabled` is false unless `finish == Reply` and the environment is local.

### Default message texts (`finish_check_service.rs:23-53`)

- `FINISH_CHECK_TEXT` (the `finish_check` setting, and the default `(None, false)` case): "You changed files and have not run anything since the last change. Before you reply, run the command that shows the change works (the tests, the program, or a look at the changed output) and check the result against each requirement in the request. Fix anything that does not meet a requirement. Then reply."
- `REQUIREMENT_CHECK_TEXT` (`requirement_check = "message"`): "Before you finish, read the request again and run a check for each requirement it states. Fix what fails, then reply."
- `SHORT_TURN_CHECK_TEXT` (`short` with the plain wording): "Before you finish, try inputs that the request's rules decide but its examples and tests do not show. Run them against your code and fix any result the rules do not allow."
- The default wording `changed_only` sends `SHORT_TURN_NEAREST_TEXT` when the turn created a source file: "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." Otherwise it sends `SHORT_TURN_CHANGED_ONLY_TEXT`: "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name. Fix a result the rules do not allow only in a file you already changed, and report any other." (`fixed_message`, `:203-221`.)

Other wordings (`unrun`, `mirror`, `count`, `count_new`, `changed_names`, `changed_listed`) are
constants in the same file, lines 31-53.

### Related

`after_check_mode` (`AS:2491`) and `AfterCheck` (`AS:2480`) turn thinking off for the next replies
(`call_model_once` maps it to `ReplyKind::AfterCheck`, `AS:1209-1213`). The `stop` hook is the other
turn end gate (`stop_hooks_hold_turn`, `agent_hooks.rs:216`, which can push a user message and keep
the turn open with `interrupt_type: "Hook"`). A check for a sub agent would be one more branch in
`reply_ends_turn` before or after `stop_hooks_hold_turn`, with its own flag cleared in
`add_task_typed` and `open_new_typed`. `FinishCheck` is a plain struct with no global state, so a
child has its own.

---

## 12. Plan mode write guard

`src/services/plan_guard_service.rs` (224 lines). The decision functions are free functions of the
command text:

```rust
pub fn edit_refusal() -> Observation
pub fn bash_refusal(command: &str) -> Option<Observation>
pub fn write_form(command: &str) -> Option<String>
pub fn snapshot(cwd: &Path) -> Option<Snapshot>
pub fn changed_since(cwd: &Path, snapshot: &mut Option<Snapshot>) -> Vec<String>
pub fn changed_note(changed: &[String]) -> String
```

### How it decides a command writes

`write_form` (`:53-57`):

```rust
pub fn write_form(command: &str) -> Option<String> {
    let text = without_heredoc_bodies(command);
    let words = shell_words(&text);
    redirection(&words).or_else(|| segments(&words).iter().find_map(|segment| segment_write(segment))).or_else(|| script_write(&text))
}
```

1. Heredoc bodies are removed (`workspace_guard_service::without_heredoc_bodies`) and the command is split into shell words (`shell_words`).
2. `redirection` (`:62-74`): a `>` operator whose target is not `/dev/null`, `NUL`, `nul`, `$null` or another descriptor (`2>&1`). Returns `> <target>`.
3. `segments` (`:79-90`): the words split at `;`, `|`, `&`, `(`, `)`, the backquote, and at `-exec`, `-execdir`, `xargs`, `sudo`, `env`, `time`, `nohup`. Leading `NAME=value` words are skipped. `segment_write` (`:100-117`) then tests each segment: the command name (folder and `.exe` removed) in `WRITE_COMMANDS`; `tee` with a non flag argument; `sed`/`perl` with `-i`, `--in-place`; `find -delete`; any argument `--write` or `--fix`; `git_write` (`GIT_WRITES`, and `git branch` with `-d -D -m -M -c -C --delete --move --copy`; `-C`, `-c`, `--git-dir`, `--work-tree` skipped as options); `package_write` (`PACKAGE_WRITES`: npm, pnpm, yarn, pip, pip3, cargo, go, gem with their install and remove subcommands).
4. `script_write` (`:162-168`): the command text contains one of `SCRIPT_WRITES` (`writeFileSync`, `writeFile(`, `appendFileSync`, `createWriteStream`, `rmSync`, `unlinkSync`, `renameSync`, `mkdirSync`, `.write_text(`, `.write_bytes(`, `shutil.`, `os.remove(`, `os.rename(`, `os.unlink(`, `File.write`, `fs::write`), or the regex `open\([^)]*,\s*['"](?:w|a|x|r\+|wb|ab)['"]` matches.

`WRITE_COMMANDS` (`:17`): `rm rmdir mv cp mkdir touch truncate chmod chown ln install dd patch unlink shred rsync Remove-Item Set-Content Add-Content Out-File New-Item Copy-Item Move-Item Rename-Item del erase copy move ren md`.

### What it blocks and what the model is told

The agent calls it from `plan_refusal` (`AS:1690-1699`), the first statement of `execute_untimed`:

```rust
fn plan_refusal(&self, action: &Action) -> Option<Observation> {
    if self.parts.session.plan.phase != PlanPhase::Planning || self.parts.config.plan.guard != "enforce" {
        return None;
    }
    match action {
        Action::Bash { command, .. } => plan_guard_service::bash_refusal(command),
        Action::Mcp { server, tool, .. } if is_edit(server, tool) => Some(plan_guard_service::edit_refusal()),
        _ => None,
    }
}
```

It runs only when the session's `plan.phase == Planning` and `plan.guard == "enforce"`
(`models/plan.rs:13-17`: `guard: String`, default `"enforce"`, other value `"prompt"`). It blocks
`bash` and the `edit` tool. Every other `Action::Mcp` returns `None`: MCP tools and `task` are not
checked. The model receives an `Observation::failed` (returncode -1, `exception_info` set):

- bash (`:46`): `Refused while planning. `{form}` changes files, and no file may change until the plan is approved. Reading files, searching and running tests or builds are allowed. Put this change in the plan.`
- edit (`:39`): `Refused while planning. The edit tool changes a file, and no file may change until the plan is approved. Read what you need, and put this change in the plan.`

`REFUSAL_PREFIX = "Refused while planning."` (`:14`). After a command that was allowed,
`note_plan_changes` (`AS:1704-1714`) compares the folder with `plan_snapshot` through
`changed_since` and appends `changed_note` to the output:
`[Plan mode: this command changed files while planning: {list}. No file may change until the plan is approved. Umbra did not restore them. Say in the plan what changed.]`

Reuse points for a read only child: `bash_refusal` and `edit_refusal` are public free functions and
take no agent state, so they can be called from a different gate. The gate in `plan_refusal` and the
refusal wording are tied to plan mode (the text says "until the plan is approved" and "Put this
change in the plan"), and the snapshot check uses `self.plan_snapshot` and
`self.parts.session.plan`. Setting a child's plan phase to `Planning` also changes how a reply with
no action ends: `reply_ends_turn` (`AS:1500`) would call `save_plan`, which writes a plan file next to
the trajectory and calls `show_plan_header` (a `live::update_header` call on the shared header).
So a child needs its own flag that calls the guard, not the plan phase.

### Weaknesses

Stated in the code comments or docs:

- `docs/plan-mode.md` (section "What the model may do while planning"): "The check reads the text of the command, so a command that builds its own write at run time can pass it. When a command that was allowed still changed files, Umbra adds a note to the result that names the files. Umbra does not restore them."
- Module comment (`plan_guard_service.rs:1-3`): "...after each command it reports files that changed anyway. It never restores a file. Tests and builds are allowed, because the model needs them to plan a fix."
- `docs/plan-mode.md` lists the covered forms, which also tells what is not covered. Reading, searching, and running tests or builds are allowed.
- `architecture.md:291` says the same of the workspace guard: "The check reads the command's text, so a command that builds a path while it runs is not stopped."

From reading the code (not stated in the repository):

- Tests and builds can write files (`cargo build` writes `target/`, `npm test` and test suites write caches, snapshots and temp files, a build script can write anywhere). Allowed on purpose.
- Programs that are not in `WRITE_COMMANDS`, `PACKAGE_WRITES` or `GIT_WRITES` pass: `curl -o`, `wget`, `tar`, `unzip`, `make`, `sqlite3`, `awk -i inplace`, `docker`, and any script the model wrote earlier and runs by name (`python run.py`, `./script.sh`). `script_write` looks only at the command text, not at the content of a file the command runs.
- Heredoc bodies are skipped (`without_heredoc_bodies`), so `cat <<EOF | sh` that pipes a script into a shell is not read.
- `git` writes are covered only for the subcommand names in `GIT_WRITES`. `git config`, `git fetch`, `git gc` and a git alias set with `-c alias.x=...` are not in the list.
- `redirection` handles `>` words. `exec 3>file`, `tee` with a flag only, and `>|` forms depend on how `shell_words` tokenizes them.
- Only `Action::Bash` and `edit` are checked. Any MCP tool that writes (a filesystem MCP server) is not blocked. A nested `task` call is not blocked.
- The changed files check needs `plan_snapshot`, which `take_plan_snapshot` (`AS:1584`) takes only when `plan.guard == "enforce"` and the environment is local, and `take_snapshot` returns `None` for a folder with more than 5,000 files (`architecture.md:328`), which turns the check off silently.
- It reports after the fact. It never restores a file.
- The refusal text names the plan, which is wrong for a sub agent.
- A model can still call `bash` when it was not offered (`action_parser.rs:84`), so a child with no bash needs a check there.

---

## 13. Recursion readiness

### Judgment

**Calling the existing loop a second time with a different message list while the outer call is
still on the stack: not on the same `Agent` value, yes on a second `Agent` value, after a short list
of changes.**

Evidence for the first half:

- `step`, `execute_actions` and every function between them take `&mut self`. The outer
  `execute_actions(&mut self, ..)` holds the borrow while `execute_untimed(&mut self, ..)` runs, so
  `self.messages = other; self.run_turn()` would have to swap the list in and out with
  `std::mem::take` or `swap`. Even then the per run fields are single instances that the outer call
  is in the middle of using: `reply_hooks` (taken at `AS:1768`, written back at `:1807`),
  `format_errors`, `finish_check`, `cut_resend`, `changed_in_turn`, `after_check`, `compaction`,
  `stats`, `baseline`, `started`, `exit`, `journal`. The outer call writes
  `push_observations(actions, &outputs, ..)` after the inner one returns, using `self.messages.len()`
  for the spill file name and the journal's per message hashes, which a swapped list would break.
- `run_turn` returns a plain `TurnEnd` and does not touch the terminal prompt, so it is a usable
  entry point for a child. ACP already drives agents that way (`acp/session.rs:185-209`) and runs
  several `Agent` values in one process, each on its own thread.

Evidence for the second half:

- `Agent::new(AgentParts { .. })` needs only owned or cloneable parts (section 1), so a child can be
  built inside `execute_untimed` from `self.parts.config.clone()`, `self.parts.mcp.clone()`,
  `self.parts.context.clone()`, `self.parts.vars.clone()`, `self.parts.cwd.clone()`,
  `create_provider`, `create_environment`.
- The child never needs `Agent::run`, `Agent::close`, `follow_up`, or `finish_title_job`. It needs
  `open_new_typed` (fresh list) or a way to set `messages` (copy), `start_turn_limits`, `run_turn`.
- Nothing in the loop assumes that it runs on the main thread or that only one `Agent` exists. The
  exceptions are the process wide values below. Nothing in the loop needs `Sync`. A nested call on the
  same thread is a new situation: ACP's agents run on separate threads, so a global that is
  "per thread" in practice is not tested for nesting.

Concrete defects that appear if a child is built and run without changes:

1. `Agent::close()` (`AS:828-842`) calls `self.parts.mcp.close()`, which shuts down every MCP server
   of the shared manager (`mcp/mod.rs:297-308`), `control_service::close()` which removes the
   parent's control folder (`control_service.rs:91-95`), and `work_clock::stop()`. The child must
   never be closed through `close()`.
2. `Agent::step` calls `publish_state()` (`AS:1011`) and `apply_control_requests()` (`AS:346`)
   unconditionally. `publish_state` writes the child's session id, model and mode into the parent's
   `state.json` (`write_state`, `control_service.rs:119`), and `take_requests` steals
   `umbra session model x` requests meant for the parent.
3. `JournalWriter::new(journal_path(&parts.trajectory_path))` truncates the file on the first write
   (`journal_repository.rs:96-99`), and `save()` writes the session index
   (`AS:2028-2049`). A child with the parent's `trajectory_path` overwrites the parent's journal. A
   child with `config.output` set uses the same file for every session (`trajectory_path(configured, id)`,
   `trajectory_repository.rs:15`). A child needs its own path, or a persistence off switch (none
   exists: `save` always calls `journal.write`).
4. `interrupt::take()` in the child consumes the press (section 8).
5. `vars["unattended"]` is cloned from the parent. In a terminal it is false, so a child's system
   prompt tells it to ask the user a question when a request is unclear, though no one can answer
   (`system.jinja:11-15`).
6. `show_status` (`AS:1432`) writes the child's numbers over the parent's status bar
   (`console::update_status`).
7. `Agent::new` opens `MemorySession` when `config.memory.enabled`, with an SQLite store. A child
   config should set `memory.enabled = false`.
8. `Agent::new` calls `resolve_window`, which may query the provider's context window. A child pays
   that on every spawn.
9. Costs and calls of the child are not in the parent's `stats`, so the parent's `cost_limit` ignores
   them unless the task code adds `child.stats` to `self.stats`. There is no public accessor.

### Process wide and agent wide state

| State | What it holds | Share with the child or give it its own |
|---|---|---|
| `interrupt::PENDING`, `PRESSES` (`interrupt.rs:15,18`), `THREAD_FLAG` | Ctrl+C press, and a per thread cancel flag | **Share.** Ctrl+C must reach the child. The child must not clear it for the parent: add a function that sets it again (none exists outside tests), and the `task` arm must call it when the child ends `Interrupted`. |
| `work_clock::CLOCK` (`work_clock.rs:52`) | One accumulating stopwatch for the session, `start` and `stop` are idempotent flags, not counters | **Share.** Time spent in the child is agent time. The child must not call `work_clock::stop()` (it is in `Agent::run` and `close`, not in `run_turn`). `step` calls `start()` only when interactive (`AS:1007`), which is harmless. `prompt_line` stops and restarts the clock around a prompt (`console.rs:486-492`), also harmless. |
| `control_service::CURRENT` and `LAST` (`control_service.rs:58,115`; `take_requests` at `:158`) | The control folder and the last `state.json` of this process's session | **Parent only.** The child must not call `open`, `close`, `publish_state`, `write_state`, or `take_requests`. Needs a "child" switch in `step`. `env_vars()` (the `UMBRA_CONTROL_DIR`, `UMBRA_SESSION_ID`, `UMBRA_BIN` given to commands) is read from `CURRENT` by `LocalEnvironment` for each command (`local.rs:64`), so a child's commands see the parent's session id. That is also what makes `session_for_run` mark any umbra started from a command as `started_inside` the parent. |
| `ui::live` statics (`live.rs:54-60`): `HEADER`, `MCP`, `CONFIG`, `COMMANDS`, `REQUESTS`, `SESSION`, `MCP_ORIGINS` | The fullscreen view's header, the MCP handle, the config, queued UI requests | **Parent only.** `apply_ui_requests` returns before `live::take_requests` when `!interactive` (`AS:347`). `switch_model`, `set_effort`, `show_plan_header` and `apply_config` call `live::update_header` and `live::set_config`, so they must not run for the child. |
| `utils::screen` transcript (`screen.rs:37`, `push_block`) and `console` footer (`console.rs:158`) | The fullscreen transcript and the status bar | **Share the screen, own the lines.** The child's `show_assistant`, `show_event`, `show_observation` push blocks into the one transcript. Silence them for the child, or wrap `events` so they appear under the parent's `task` run. |
| `console::QUIET`, `VERBOSE` | Output switches | **Share.** |
| `console::LINES`, `STDIN_CLOSED` (`console.rs:348,352`) | The stdin line queue | **Share.** A non interactive child leaves typed lines for the parent's next step (section 8). |
| Journal writer (`Agent.journal`, `JournalWriter`) and `trajectory_path` | The `.journal.jsonl` file, hashes of written messages | **Own.** A different `trajectory_path` for the child (or the child's trajectory inside the parent's folder). The first write truncates. |
| Session index (`~/.umbra/sessions/<id>.json`, `save_index`, `new_session_id` which reserves a file) | One listing entry for each session id | **Own, or skip.** A child with its own `SessionInfo.id` appears in `umbra sessions` and the resume picker. `memory_for_session` (`AS:2190-2199`) treats a non empty `started_inside` as "a model started this session" and turns memory off for it. |
| `outputs_dir(trajectory)` | Spill files `<messages.len()>.txt` | **Own.** Follows from the child's `trajectory_path`. |
| `McpManager` (`Arc`) | Servers, clients, version | **Share.** Never call `mcp.close()` from the child. The client mutex serializes calls, which is fine on one thread. `refresh_mcp` is per agent through `mcp_version`. |
| Persistent shell state (`LocalEnvironment.state_file`, `new_state_file`, `local.rs:212`) | The working directory and exported variables, saved after each command to a temp file | **Own for a clean child.** A new `LocalEnvironment` has its own file and starts in the config `cwd`, so the child does not see the parent's `cd` or exports. Share (move the parent's `Box<dyn Environment>` in for the call) only when the child must continue in the parent's shell. A Docker environment starts a container in `create_environment`, so a second one is expensive and removed on `close`. |
| Change summary snapshot (`LocalEnvironment.changes`, `ChangeState`) | The folder as the last command left it, used to list `A`/`D`/`M` files after each command | **Own with the environment.** If the child writes files, the parent's next command lists them as changed (the parent's snapshot is older). That reports the child's changes to the parent model, which may be wanted. |
| Plan snapshot (`Agent.plan_snapshot`) | The folder snapshot for the plan guard | **Own.** |
| `FinishCheck` (`Agent.finish_check`) | Fingerprint of the folder before a command, `changed`, `asked`, counters | **Own.** It is per agent. Note the parent's check is blind to a child's writes: `changes_files` at `AS:1779` is true only for bash and edit actions, so a `task` action takes no fingerprint and does not set `changed_in_turn`. A parent turn whose only change came from a child will not get the finish check or the `reasoning_budget_after_change` signal unless `task` is added there. |
| `HookRunner` (`parts.hooks`) | Hook processes, records, notices, stop state, counters | **Own** (`HookRunner::empty()`), or move the parent's runner in for the call. It is not `Clone` and holds child processes for hooks with `persistent = true`. A child with its own empty runner skips every hook. Sharing means the child's tool calls fire the parent's `pre_tool_use` hooks, with the parent's stop state and counters. |
| Telemetry (`telemetry::TELEMETRY`, `OnceLock`, `telemetry/mod.rs:60`) | A tally of feature uses, a crash breadcrumb | **Share.** `started` and `used` take a mutex. The child's bash and edit calls would count as tool uses. The `task` tool counts as `"mcp"` until `features::TOOLS` has it. |
| `Agent.events` (`Box<dyn AgentEvents>`) | The front end's callbacks: terminal view, ACP session updates, editor permission prompts | **Own** (`NoEvents`) for a silent child. `TerminalEvents` keeps a `runs` map keyed by action index that `reply()` clears (`terminal_events.rs:50-53`), so one instance must not receive two agents' events. For ACP a wrapper must send child updates to the editor if they should show. `events.confirm` is how ACP asks for permission, so a child with `NoEvents` and `Interaction::detached(Yolo)` never asks. |
| `Agent.interaction` | Mode, whitelist, interactive flags | **Own.** Copy the parent's current `mode` at spawn time (the person may have typed `/y`). `interactive = false` makes the child never prompt, never ask for raised limits, and return `Interrupted` instead of showing the comment prompt. |
| `guard` (`GuardState`) and `dir_paths` | Workspace guard: allowed folders, paths the person typed (`learn_user_paths(&self.messages)`) | **Own.** Built from `config.environment` in `Agent::new`. With a fresh message list the child does not learn the paths the person typed in the parent's conversation. |
| `usage_service` (`usage_service::start`, `turn_ended`) | A poll of the Claude usage endpoint | **Parent only.** Called from `switch_model` and `after_turn`, which the child never reaches. |
| `memory` | SQLite store session | **None** for the child (`memory.enabled = false`). |
| `plan` state (`parts.session.plan`) | Plan phase, text, file | **Own** (a fresh `SessionInfo`). |
| Template `vars` | Cloned `Value` | **Own copy**, with `unattended = true`. |

### Bottom line on difficulty

The loop is not re-entrant on one `Agent`, but it does not need to be: `Agent` is a value, and ACP
already runs several in one process. The work to nest a second one on the same thread is:
(a) build the child `AgentParts` inside the `task` arm of `execute_untimed`; (b) give the child its
own provider, environment, hooks, events, interaction, trajectory path and session id; (c) add a
child switch in `step` that skips `publish_state`, `apply_control_requests`, `show_status` and the
UI request path; (d) never call `close` on the child; (e) add an `interrupt` function that sets the
flag again, and call it when the child ends `Interrupted`; (f) read the child's `TurnEnd` and
`stats` (a new accessor) and add its cost and call counts to the parent; (g) for a forked context,
copy `self.messages`, make the unanswered tool calls of the current reply valid
(`session_service::repair_history` is the nearest existing code), and give the child a system
prompt that fits it.
