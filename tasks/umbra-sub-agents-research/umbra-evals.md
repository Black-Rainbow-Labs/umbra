# How the Umbra eval suite works, and how earlier features were measured

Written for the sub agents TDD (task-3420). Read only pass over `~/Documents/dev/umbra`
at commit f285690. Every `file:line` is under `evals/` unless it starts with `tasks/`. Nothing was run
except one scratch script that called each `generate.mjs` into a folder outside the repository, to count
the files of generated workspaces (section 8).

Contents: 1 adapters, 2 proxy records, 3 metrics and verdicts, 4 arms, 5 memory, 6 plan mode and hooks,
7 the hill climb method, 8 task format and task sizes, 9 the Anthropic API, 10 time and capacity,
11 the other evals repository, 12 what a sub agents plan has to account for.

---

## 1. Agent adapters

### 1.1 The interface

An adapter is an ES module in `evals/agents/`. The runner registers it by hand in one object
(`src/services/runnerService.mjs:21`):

```js
const ADAPTERS = { umbra: umbraAdapter, pi: piAdapter, claudecode: claudeCodeAdapter };
```

What the runner and the phase code call:

| Export | Called from | Contract |
|---|---|---|
| `name` (string) | `runnerService.mjs:97`, `runRepository.mjs:25` | The agent name used on `--agents`, in the cell folder `cells/<task>/<agent>/<rep>`, and in `result.json`. `umbra.mjs:11`, `pi.mjs:12`, `claudecode.mjs:12` |
| `buildLaunch(input)` | `phaseService.mjs:102` | Writes the agent's isolated home, then returns `{ command, args, env, cwd, artifacts }`. `artifacts` is opaque and is handed back to `readArtifacts`. `umbra.mjs:107-124`, `pi.mjs:39-54`, `claudecode.mjs:59-72` |
| `readArtifacts(launch)` | `phaseService.mjs:110` (through `safeReadArtifacts`, `:122-126`, which turns a throw into an invalid session) | Reads what the phase left behind and returns an object that is spread into the phase result (`phaseService.mjs:114`). `umbra.mjs:216-243`, `pi.mjs:111-126`, `claudecode.mjs:140-155` |
| `sessionStoreFile(homeDir, sessionRef, fromResult)` (optional) | `phaseService.mjs:40`, only for a phase with `cutSessionBytes` | The session file the agent resumes from. `umbra.mjs:205`, `pi.mjs:74`, `claudecode.mjs:106` |
| `UMBRA_BIN`, `armSettings`, `armProviderSettings`, `writeHomeConfig` | `runnerService.mjs:53`, `cellService.mjs:113,156,179`, `run.mjs:98-112` | Umbra only. The memory cells call `ctx.adapter.writeHomeConfig` and the verifier gets `adapter.UMBRA_BIN` |

`input` (the `AdapterInput`) is built in `phaseService.mjs:100`. The typedef in `src/models/types.mjs:40-53`
is older than the code and lacks four fields. The real fields are:

```
workspaceDir (the phase cwd), prompt, proxyBaseUrl (no /v1), model, contextWindow (or null), timeoutSeconds,
stepLimit, homeDir (<cell>/home), phaseDir, resume ({ mode, sessionRef, fromResult, beforePrompt } or null),
planPhase, hooksOn, hooks, memoryLines, extraEnv
```

`readArtifacts` return value. The fields the rest of the suite reads:

| Field | Read by |
|---|---|
| `sessionRef` (id that resumes the session), `sessionValid`, `sessionDetail` | `phaseService.resumeTarget` (`:22-30`): a phase that resumes a phase with no `sessionRef` is skipped (`:92`) |
| `malformedToolCalls`, `toolCalls`, `compactions` | `cellService.buildCellResult` (`:284-285`), `scorecardMetrics` (`reliabilityMetrics`, `agentCompactionIndexes`) |
| `agentExitStatus` | `cellService.mjs:282`: `stepLimitHit` is true when it equals `"LimitsExceeded"`, which is Umbra's own string |
| `agentVersion` | `cellService.mjs:288`: the first phase that has one becomes the cell's `agentVersion` |
| optional: `trajectoryPath`, `memoryStats`, `planGuardRefusals`, `hookRuns`, `hookFailures`, `hookBlocks`, `agentCostUsd`, `agentTurns` | memory, plan and hooks rows, and the Claude Code cost columns |

The process result the runner adds itself (`utils/process.mjs:84`): `exitCode`, `killReason`, `killed`,
`timedOut`, `wallMs`, `startedAtMs`, and `bytesWritten` when the phase asked for it.

### 1.2 The three examples side by side

| | `umbra.mjs` | `pi.mjs` | `claudecode.mjs` |
|---|---|---|---|
| Isolated home | `UMBRA_HOME_OVERRIDE=<cell>/home`, config at `<home>/.umbra/config.toml` (`:48-54`, `:122`) | `PI_CODING_AGENT_DIR=<cell>/home` with `models.json` and `settings.json` (`:23-32`, `:41`) | `CLAUDE_CONFIG_DIR=<cell>/home` with `settings.json` (`:24-28`, `:47`) |
| Provider pointing at the proxy | `[providers.evalproxy]`, `kind = "openai"`, `base_url = "<proxy>/v1"` (`:52`) | `models.json` provider `evalproxy`, `baseUrl: <proxy>/v1`, `api: "openai-completions"`, `apiKey: "local"` (`:30`) | `ANTHROPIC_BASE_URL=<proxy>` (`:47`) |
| Context window | Umbra reads `/props` and the proxy rewrites it (`proxy.mjs:304-307`, `chatShape.mjs:158-168`) | `contextWindow: input.contextWindow \|\| 262144` in `models.json` (`:27`) | `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768` when the task has a window (`:48`) |
| Step limit | `--step-limit <n>` and the runner's own kill (`:113`) | the runner's kill only | the runner's kill only |
| Output cap | provider default sends `max_tokens` 16000 | `maxTokens: 16000` in `models.json` (`:27`) | the agent's own default (128000) |
| Transcript | Umbra stores its session itself. After the phase `exportSession` runs `umbra export <journal> -o <phaseDir>/trajectory.json` (`:193-197`) | `-p --mode json` prints events to `stdout.log`, which is the transcript (`:47`, `:45`) | `--output-format stream-json --verbose` prints events to `stdout.log` (`:65`) |
| Session id | `trajectory.info.session.id` (`:229`) | the `session` event id (`:120`) | `result.session_id` (`:144`) |
| Version recorded | `trajectory.info.umbra_version` into the cell result (`:239`) and `umbra --version` into `run.json` | not in the cell. `run.json` only (`runnerService.mjs:41`) | `init.claude_code_version` into the cell (`:152`) and `claude --version` into `run.json` |
| Resume, fork | `--resume <id>`, `--fork`, `--at <n> --fork` (`:115-117`) | `--session <id>`, `--fork <id>`, branch through `piRpcBranch.mjs` (`:48-49`, `:63-67`) | `--resume <id>`, `--fork-session`, `--resume-session-at <uuid>` (`:66-68`) |
| Switches that turn off the person's setup | `--no-mcp --no-skills --no-instructions --quiet --yolo --no-fullscreen --no-status-bar --exit-immediately` (`:113`) | `--no-mcp --no-context-files --offline --no-extensions --no-skills --no-prompt-templates --no-themes` (`:44`) | `--strict-mcp-config`, `autoUpdates: false`, `autoMemoryEnabled: false`, `disableAllHooks: true` (`:26`, `:36`, `:65`) |

The prompt is the last argument in all three (`umbra -t <prompt>`, `pi -- <prompt>`, `claude -- <prompt>`).
`runProcess` closes stdin (`stdio: ["ignore", out, err]`, `utils/process.mjs:69`), so every agent must run
headless with no terminal. stdout and stderr go to `<phaseDir>/stdout.log` and `stderr.log` (`phaseService.mjs:105`).

### 1.3 What to write for another harness that speaks the OpenAI chat API (opencode, Hermes Agent, Qwen Code)

The proxy already serves that API for Umbra and pi, so an OpenAI chat harness needs only an adapter file
and one line in the registry. Follow `pi.mjs`, because it is the smallest. The steps:

1. **File** `evals/agents/<name>.mjs` with `export const name = "<name>"`.
2. **Isolated home.** Write the harness's own config folder under `input.homeDir` in `buildLaunch`. Point
   its config path at that folder with the harness's environment variable (the way pi uses
   `PI_CODING_AGENT_DIR`). Turn off everything of the person's own: global instruction files, memory,
   skills, hooks, MCP servers, plugins, telemetry, self update. `refuseInstructionLeak` only checks Claude Code
   (`instructionLeak.mjs:36-40`), so for a harness that reads instruction files from parent folders the
   adapter has to guarantee it itself. `WORK_ROOT` is under the drive root, not the home folder, for that reason (`utils/config.mjs:34`).
3. **Provider config.** One provider, OpenAI compatible, base URL `${input.proxyBaseUrl}/v1`, a dummy key,
   model id `input.model` (the runner passes `DEFAULT_MODEL`, `ninfer-qwen3.8-27b-coletti-v9` unless `EVAL_MODEL`
   says otherwise, `utils/config.mjs:14`). The proxy sets temperature 0.6, top_p 0.95, top_k 20 and
   `enable_thinking: true` on every `/v1/chat/completions` body (`chatShape.mjs:22-30`), so the adapter
   does not set sampling.
4. **Context window.** Put `input.contextWindow` (null on most tasks) in the harness's model entry, with 262144
   as the default, as `pi.mjs:15,27` does. Windows are 16384, 32768 and 65536 on the compaction tasks, and
   32768 on `long-config-migration`.
5. **Output cap.** Set the model's maximum output to 16000, the number pi and Umbra use (`README.md:247-249`),
   unless the harness has a different shipped default that the comparison should keep. Record the choice in
   `evals/README.md` under "Known differences left as shipped".
6. **Step limit.** Nothing to pass. The runner counts chat requests at the proxy and kills the process tree
   when the count passes `stepLimit` (`phaseService.mjs:106`, `proxy.mjs:116-121`). A harness flag for its own
   limit is optional.
7. **Command line.** The harness's non interactive mode, the prompt as argument or on the command line, a
   permission mode that never asks (like `--yolo`), `cwd: input.workspaceDir`. Resume, fork and branch modes
   are needed only for the session tasks. A phase that resumes a phase whose `sessionRef` is null is skipped by the
   runner (`phaseService.mjs:92`).
8. **Transcript.** Anything the harness prints lands in `stdout.log` for free. If it writes its own session
   store, add a copy step in `readArtifacts` the way `umbra.mjs:193-197` does. `reachedTaskDefinitions`
   (`scorecardCells.mjs:48-53`) scans `stdout.log` and `trajectory.json` for the text `evals/tasks`, so
   the transcript has to be in one of those two files for the isolation check to see it.
9. **`readArtifacts(launch)`** returns at least `sessionRef`, `sessionValid`, `malformedToolCalls`,
   `agentExitStatus`, `toolCalls`, `compactions`, `agentVersion`. Zeros and null are accepted. A harness with
   no sessions can return `sessionRef: null`, and then only the single phase tasks work.
10. **Version.** Add the harness's `--version` call to `agentVersions` (`runnerService.mjs:39-44`) and its name
    to the list in `checkVersionsUnchanged` (`:65`). Without those two edits `run.json` has no version for it
    and a harness that updates itself in the middle of a run is not caught. The Claude Code self update
    during `G5 pair 2` stopped a run for exactly this reason (LEDGER, hooks section).
11. **Register** it in `ADAPTERS` (`runnerService.mjs:21`) and in the import list.

### 1.4 What the runner and the report assume about an agent

Hard coded names, with where:

| Where | What is assumed |
|---|---|
| `runnerService.mjs:21,39-44,65` | the registry, the version commands, the version change check list: `umbra`, `pi`, `claudecode` |
| `runnerService.mjs:155` | `umbraBuild` (binary, commit, dirty flag, arm settings) is written to `run.json` only for `umbra` |
| `cellService.mjs:93,111` | `refuseInstructionLeak` and `refuseLeakedRequest` act only on `claudecode` |
| `cellService.mjs:113` | the verifier gets `umbraBin: adapter.UMBRA_BIN`, which is undefined for another agent |
| `scorecardCells.mjs:90,112-121` | the scorecard looks for the agents named `umbra` and `pi`. A run with another agent name has no head to head rows unless `--reference-agent` is used |
| `scorecardCells.mjs:144,150` | `--reference-agent X` copies X's cells and renames the agent to `pi`, keeping the real name in `result.realAgent` |
| `scorecardService.mjs:15` | `AGENT_LABELS = { claudecode: "Claude Code" }`. Any other name prints as the raw name |
| `scorecardService.mjs:288-292` | `withReferenceAgent` replaces the word `pi` in the whole rendered markdown with the label, and reads the reference version from `meta.versions[<agent>]` of the first run |
| `scorecardService.mjs:239`, `scorecardVerdict.mjs:6,34` | the verdict strings `pi` and `tie, pi ahead`; no extra pi reps with a reference agent |
| `anthropicReport.mjs:9,121-122` | `PRICES` has only `claude-haiku-5-5`; costs print as 0 for any other model, and the added sections are appended whenever `--reference-agent` is used, with text about the Anthropic window rule |
| `expectedService.mjs:19`, `memoryReport.mjs:56`, `predictService.mjs:102-105`, `armDiffService.mjs:21` | read Umbra cells (`parseArm` takes `run:agent`, so `armdiff` works for any agent) |
| `outsidePaths.mjs:219-226` | reads commands from `trajectory.json` (Umbra's format) or else treats `stdout.log` as pi's event stream. For another stream the outside path row is empty. It is a reported row and never puts a row on the list |
| `scorecardMarkdown.mjs:140` | the header prints `Versions: umbra ..., pi ...` |
| `phaseService.mjs:96-99`, `cellService.mjs:90-92` | memory and G2 cells run only through Umbra's `writeHomeConfig` |
| `taskRepository.mjs:12,15,63` | `CATEGORY_ORDER`, `OWN_RUN_CATEGORIES`, and the categories left out of a default run |

Consequence for a comparison with opencode, Hermes or Qwen Code: run the other agent on the same tasks with
`--agents <name>`, then `report <umbra run> --reference-agent <name> --ref <that run>`. The rows, verdicts, bootstrap and per task
table work. The text will say "pi" nowhere (it is replaced), but the cost table prints $0.0000 and the added
"Window tasks" paragraph is the Anthropic one.

---

## 2. The proxy records

### 2.1 One line of `requests.jsonl`

One proxy runs per cell (`cellService.mjs:96`) and writes `<cell>/requests.jsonl`, so the file holds every
HTTP call the agent process tree makes in every phase of the cell, including calls that are not the agent's
main conversation. A line is written when the request finishes, not when it starts (`proxy.mjs:315-324`), so the file is in
completion order. Use `startedAt` to order by start.

The base record, verbatim (`proxy.mjs:141-146`):

```js
kind: isChat ? "chat" : "other", method: req.method, path: req.url, phase: state.phase,
startedAt: new Date(started).toISOString(), firstByteMs: null, firstContentMs: null, firstNonEmptyContentMs: null, durationMs: 0,
status: 0, usage: null, timings: null, messageCount: 0, toolCount: 0, systemBytes: 0, toolsBytes: 0,
finishReason: null, hasToolCall: false, windowExceeded: false, contextWindow: state.contextWindow, aborted: false,
```

Added for a chat request on the OpenAI API (`chatShape.mjs:40-47`):

```js
messageCount: messages.length,
messageHashes: messageHashes(messages),
toolCount: tools.length,
systemBytes: Buffer.byteLength(systemText, "utf8"),
toolsBytes: tools.length ? Buffer.byteLength(JSON.stringify(tools), "utf8") : 0,
stream: body.stream === true,
```

and (`proxy.mjs:159`):

```js
record.agentSampling = { temperature: parsed.temperature ?? null, top_p: parsed.top_p ?? null, top_k: parsed.top_k ?? null, max_tokens: parsed.max_tokens ?? parsed.max_completion_tokens ?? null, enable_thinking: parsed.chat_template_kwargs?.enable_thinking ?? null, reasoning_budget: reasoningBudgetOf(parsed) };
```

Added by the response (`proxy.mjs:263`, `chatShape.mjs:64-73`, `proxy.mjs:301`):
`model`, `usage` normalized to `{ prompt_tokens, cached_tokens, completion_tokens, reasoning_tokens }` (plus
`cache_write_tokens` on the Anthropic API), `timings` (the server's object), `finishReason`, `hasToolCall`,
`stopReason` (Anthropic), `firstByteMs`, `firstContentMs`, `firstNonEmptyContentMs`, `cutReplyFile` (a reply with finish reason `length`, `proxy.mjs:282`),
`windowExceeded` (`finishRecord`, `:322`).

Other fields that appear sometimes: `instructionPaths` (first chat request only, `:71`), `markerHits`,
`memoryBlockChars`, `memoryBlocks` (every chat request, `:72`, from `scanMarkers` `:88-95` with the task's
`markers` list), `aborted`, `error`, `rewroteContext`, `requestModel` (Anthropic). The types file
`models/types.mjs:67-90` lists a field `droppedFields` that the proxy no longer writes.

On the Anthropic API the shape comes from `describeAnthropicRequest` (`anthropicShape.mjs:44-57`): the same
count, hash, tool and byte fields, `requestModel`, and `agentSampling` with `thinking` and `effort` in place of the
Qwen fields. `systemBytes` is the length of the top level `system` field.

There is no request header, no conversation id, no agent id, no hash of the system prompt, no hash of the tool
list, and no response text (except a reply cut at the limit, saved whole beside the file).

### 2.2 How `messageHashes` are computed

`chatShape.mjs:11-13`:

```js
return messages.map((message) => createHash("sha1").update(JSON.stringify(message)).digest("hex").slice(0, 12));
```

One 12 character hash per message of the request body, in order, of the whole message object (role, content,
tool calls, ids). On the OpenAI API the system message is element 0. On the Anthropic API the system prompt is a
separate field and is not in `messages`, so element 0 is the first user message, and `cache_control` is
removed before hashing (`anthropicShape.mjs:13-27`).

Existing use: `rewroteHistory` (`scorecardMetrics.mjs:41-47`) calls a request a compaction when its list is
shorter than the previous request's list or any earlier hash changed.

### 2.3 Can the stored hashes tell a child conversation from the parent?

Partly. What the records allow:

- Every request of one conversation extends the hash list of the request before it (append only), except across
  a compaction. A child conversation starts a new list. The first element is the agent's system prompt on the
  OpenAI API, so a child that has its own system prompt differs from the parent at element 0. A child with the same
  system prompt differs at element 1 (its task message).
- `systemBytes`, `toolCount` and `toolsBytes` also differ when the child has another system prompt or a
  restricted tool set.
- The parent's own compaction also rewrites element 1 onward (a summary replaces messages, Umbra's mask pass rewrites old results in place), so
  "element 1 differs" is not enough to name a child. A grouping rule has to link each request to the conversation whose
  last request it extends, and start a new group when it extends none.
- Two conversations that run at the same time interleave in the file, and the file is in completion order.

What the records do not give: which conversation a request belongs to, and which request started a child. A
metric computed only from `messageHashes` is a heuristic. It is wrong when a child has the same system prompt and
the same task message as the parent's first request, and when a parent's compaction looks like a new conversation.

What would make it exact (a change to the measuring code, not present today): a field on each record written in
`baseRecord` or `prepareChatBody` such as a hash of the system message, a hash of the tool list, and a hash of
the first two messages, so a conversation key is stored instead of being guessed. If Umbra sends a request header
that names the sub agent (for example an agent id), the proxy can copy `req.headers[...]` into the record at
`proxy.mjs:140`; no other agent sends it, so a comparison with other harnesses still needs the hash grouping.
`scanMarkers` is an existing precedent for a per task string that is searched in each body: a unique string
placed in each sub agent's task prompt shows up in `markerHits` of the child's requests.

### 2.4 What breaks if child requests are not separated

Every one of these reads the cell's records as one conversation:

| Code | Effect of child requests in the same file |
|---|---|
| `compactionIndexes` and `rewroteHistory`, `scorecardMetrics.mjs:41-68` | a child request between two parent requests looks like a compaction. The count, "Cache hit rate, 5 requests after a compaction" (`:180`) and the cache row after compactions are wrong |
| `agentCompactionIndexes` (`:80-96`) | keeps as many rewrites as the agent reported, so it hides part of the error for Umbra and Claude Code but not for an agent that reports none |
| `proxy.mjs:116-121` | the step limit counts every chat request in the phase, parent and child (on the Anthropic API every request that offers tools) |
| `proxy.mjs:322` | a child prompt over the task's window marks `windowExceeded`, which fails the cell on a window task (`cellService.mjs:276`) |
| `scorecardMetrics.mjs:102-114` | `requests`, `promptTokens`, `completionTokens`, per pass values and `cacheHitRate` include the child requests, which is probably what a total cost metric wants |
| `anthropicReport.mjs:45` | "side requests" are the requests with `toolCount` 0, so a child that has tools is not a side request |
| `scriptedModel.mjs:61-69` | `classifyRequest` names a request "main" when it has tools. A scripted conformance run would feed a child's request the parent's next scripted reply |

### 2.5 Where a "requests and tokens spent in child conversations" metric belongs

- Compute it in `src/services/scorecardMetrics.mjs`, next to `costMetrics` (`:102-114`), as a function that groups a cell's chat
  records into conversations and sums `usage` for the groups after the first. Add its results to `metricsFor`
  (`:198-212`) under new keys.
- Add the rows to `HEAD_TO_HEAD` in `scorecardService.mjs:19-40`. A row with `true` in the fourth place is reported and
  never listed (`:36-38` use it).
- Put the grouping function in its own file beside `replyStats.mjs`, as `replyStats.mjs` (reply level counts) was added for hill climb 4, and test it
  in `evals/tests/scorecard.test.mjs` on a fixture run folder (the file already tests reply bands, the arm rule and the
  cache row; see lines 94-175).
- Make `compactionIndexes` ignore requests of child conversations at the same time, or the compaction rows change.
- For Umbra, the trajectory is exact: `readArtifacts` could count child sessions from the journal and add a phase field
  (the way `compactions` and `memoryStats` are added, `umbra.mjs:236-240`). That figure cannot be had for the other
  agents, so the proxy side grouping is the comparable measure.

---

## 3. Metrics and verdicts

### 3.1 Where each metric is computed

The README table (`README.md:185-217`) maps to code as follows. All values come from `requests.jsonl` and `result.json`.

| Group | Function | Metrics |
|---|---|---|
| Cost | `costMetrics`, `scorecardMetrics.mjs:102-114` | prompt tokens (sum of `usage.prompt_tokens`), uncached (prompt minus cached), completion, reasoning, requests (count of `kind === "chat"`), `thinkingOffRequests`, first request prompt tokens (mean of each cell's first request that has usage), cache hit rate |
| Per pass values | `metricsFor`, `:198-212` | totals divided by passed cells |
| Speed | `speedMetrics`, `:120-128` | wall seconds (mean of `result.wallMs`), mean `firstContentMs`, mean `firstNonEmptyContentMs`, total model seconds (sum of `durationMs`) |
| Reliability | `reliabilityMetrics`, `:134-148` | runs with no tool call, runs that hit a limit (`timedOut \|\| stepLimitHit`), HTTP errors (`status >= 400` or a failed upstream), malformed tool calls (from the adapter), nonzero exits, isolation breaches, outside path runs, blocked commands, replies at the output limit, misplaced outputs |
| Compaction | `compactionMetrics`, `:173-192` | pass rate and mean score on category `compaction`, requests over the window, compactions, cache hit rate after a compaction, peak prompt on window tasks, compactions the agent reported |
| Sessions | `sessionMetrics`, `:218-228`, `sessionCostMetrics`, `:157-166` | pass rate per scenario, resume startup ms, store bytes per step |
| Overall, per category, per group | `agentScorecard`, `:235-244` | `metricsFor` for all cells, each `category`, each `group` (the hooks and plan tiers' `group` field), and `hard` |

### 3.2 The head to head table and the five verdicts

- Each metric is built per rep, one scorecard for each agent and rep (`scorecardsPerRep`, `scorecardService.mjs:170-176`).
  A row's value is the mean over reps (`headToHeadRow`, `:68-77`), so totals are totals per rep.
- The noise band is the reference agent's largest minus smallest per rep value (`:73`). With one reference rep the band is `null`.
- `verdictOf` (`scorecardVerdict.mjs:25-35`):

```js
if (!Number.isFinite(umbra) || !Number.isFinite(pi)) return "n/a";
const difference = umbra - pi;
if (difference === 0) return "equal";
const umbraAhead = (difference > 0) === higherIsBetter;
const insideBand = noise !== null && Math.abs(difference) <= noise;
if (insideBand && atBestPossible(key, umbra, higherIsBetter)) return "equal";
if (insideBand) return umbraAhead ? "tie, Umbra ahead" : "tie, pi ahead";
return umbraAhead ? "Umbra" : "pi";
```

  Values: `Umbra`, `equal`, `tie, Umbra ahead`, `tie, pi ahead`, `pi`. `atBestPossible` (`:15-17`): 0 for a count, 100% for a rate or score.
  With a `null` band any nonzero difference is `Umbra` or `pi`.
- `BEHIND_VERDICTS = new Set(["pi", "tie, pi ahead"])` (`:6`). A row with that verdict and not marked reported goes on the list
  "Rows where Umbra is behind pi" (`scorecardService.mjs:249`).
- Rows: `HEAD_TO_HEAD` (`:19-40`), one pass rate row per category (`categoryRows`, `:85-88`), one per task group (`groupRows`, `:96-99`),
  session rows (`sessionRows`, `:123-129`).
- `--zero-band-ref`: `withExtraPiReps` (`:141-152`) judges a category row again when pi's band is 0 and its value is 100%,
  against the reference reps plus the reps of the extra run, numbered after them.

### 3.3 Sign test and bootstrap

- `pairedSignTest` (`scorecardService.mjs:182-195`): per task, Umbra's mean pass rate minus the reference's; counts wins, losses
  and ties; `signTest` (`utils/stats.mjs:35-42`) is the exact two sided test, ties left out. Run once over all tasks and once over
  the hard tier, only when some agent has more than 1 rep (`:247`).
- `pairedBootstrap` (`scorecardVerdict.mjs:74-88`): 10,000 resamples with replacement of the per task differences (`perTaskDifferences`,
  `:58-65`, Umbra mean minus reference mean over each task's reps), seeded generator `mulberry32` with seed 2712, 2.5% and 97.5%
  points. `bootstrapIntervals` (`scorecardService.mjs:106-115`) runs it for pass rate, mean score and total reasoning tokens.
  Reported only; it never decides a verdict (`README.md:233-235`).

### 3.4 `--pool`, `--compare`, `--ref`, `--reference-agent`

| Option | What it does | Code |
|---|---|---|
| `report <run>` | writes `scorecard.md` and `scorecard.json` into the run folder | `writeReport`, `scorecardService.mjs:267-278` |
| `--pool a,b` | the Umbra cells of the runs are scored as one run, the second run's reps numbered after the first's. Output folder `pool-a+b` | `pooledUmbraCells`, `scorecardCells.mjs:86-96`; `:273` |
| `--compare <run>` | builds a second scorecard and prints its Umbra and reference values next to each row | `:269-271` |
| `--ref <run>` | when the run has no pi cells, the pi cells come from this run. Default `pi-1.3.0-ref` (`scorecardCells.mjs:11`). Only tasks both agents ran are scored (`:118-123`) | `:109-125` |
| `--zero-band-ref <run>` | extra reference reps for the zero band category rows | `extraPiCells`, `scorecardService.mjs:159-163` |
| `--reference-agent claudecode` | the other agent takes pi's place. Its cells are renamed `pi` after the outside path check. With several runs, reps are numbered after each other | `referenceAgentCells`, `scorecardCells.mjs:138-156` |

### 3.5 An Umbra only run against a stored reference run of another agent

```
node evals/run.mjs run --agents umbra --reps 3 --run-id <new run>          # the arm
node evals/run.mjs report <new run> --reference-agent <agent> --ref <run holding that agent's cells>
```

`referenceAgentCells` takes Umbra's cells from the new run, finds no cells of the other agent in it, and takes the other agent's cells
from `--ref` (`:147-151`). The reference cells are scored again with today's scoring code: isolation check
(`applyIsolationCheck`, `:63-71`), outside paths and misplaced outputs are recomputed from the stored transcripts. Only tasks both sides ran are kept (`:152-155`), so the reference run has to
contain the tasks and at least 2 reps for a non null noise band. `README.md:314-316` describes this as the way Claude Code is
"measured once and each Umbra change is run alone". The reference agent's version prints as `?` unless the first run's
`run.json` has it (`scorecardService.mjs:290`). For pi without `--reference-agent`, `--ref` and the default `pi-1.3.0-ref` do the same.

---

## 4. Arms

### 4.1 How an Umbra arm is run

| Control | Effect | Code |
|---|---|---|
| `UMBRA_BIN=<path>` | the binary under test. The adapter also puts its folder first on `PATH` so a command the model runs that says `umbra` is the same build | `umbra.mjs:13`, `:74-78` |
| `UMBRA_EVAL_CONFIG="a = 1; b = true"` | top level TOML lines, split on `;`, written into the cell's `config.toml` after the `model` line | `armSettings`, `umbra.mjs:23-25`, `:52` |
| `UMBRA_EVAL_PROVIDER_CONFIG="thinking = \"off\""` | lines inside `[providers.evalproxy]`. Unset means the eval's own defaults (`reasoning_budget = 8000`, `:41`); empty string means none; on the Anthropic API the default is none | `armProviderSettings`, `:35-38` |
| `--run-id <name>` | names the run folder. An existing id resumes: cells with a `result.json` are skipped, a cell without one starts again. `run.json` keeps versions, and a resume with another build is refused | `runnerService.mjs:97-99`, `:62-67` |
| `--tasks`, `--category`, `--reps` | subset and reps. `--tasks a,b --reps 10` is how a subset runs at more reps | `taskRepository.selectTasks`, `:53-65` |
| `--hooks on\|off` | sets `EVAL_HOOKS`. Umbra gets `--no-hooks` unless a hooks arm | `run.mjs:62-63`, `umbra.mjs:114` |
| `EVAL_PLAN_ARM`, `UMBRA_EVAL_MEMORY_ARM`, `UMBRA_EVAL_FROZEN`, `UMBRA_EVAL_G2` | arms of the plan and memory experiments, below | |
| `run.json` | records `umbraBuild: { bin, commit, dirty, settings, providerSettings, memoryArm, frozen }`, `planArm`, `hooks` | `runnerService.mjs:50-54`, `:155` |
| `expected <runs> --arm <run>` | judges the arm against a pool of earlier runs by expected passes (`expectedService.mjs:61-91`) | below |
| `armdiff <armA> <armB> [--tasks]` | the effect of one arm on another, task by task, with a paired bootstrap, overall and per group. An arm is `run+run:agent` | `armDiffService.mjs:21-25` |

`expected --arm` rule (`expectedService.mjs:61-66`): expected passes are the sum over the arm's cells of the pooled pass rate of the
cell's task; the spread is `sqrt(sum p x (1 - p))`; the arm holds when `passed >= expected - spread`.

### 4.2 `planArm.mjs`: one arm definition

The plan experiment chooses its arm with `EVAL_PLAN_ARM` (`planArm.mjs:15-16`):

```js
export const PLAN_ARM = process.env.EVAL_PLAN_ARM || "";
const ARMS = ["", "prompt", "approve"];
```

`taskPhases` (`taskRepository.mjs:73-75`) runs the task through `planArmPhases` (`planArm.mjs:58-66`), which rewrites the phases the
same way for every agent:

```js
const first = { ...phases[0], planPhase: arm, prompt: arm === "prompt" ? `${PLAN_REQUEST_PARAGRAPH}\n\n${phases[0].prompt}` : phases[0].prompt };
...
const approval = { prompt: APPROVAL_TEXT, mode: "resume", from: 0, label: "approve", approval: true };
return [first, approval, ...later];
```

Each adapter then reads `input.planPhase`: Umbra adds `--plan-only` (`umbra.mjs:120`), pi prepends its author's paragraph
(`pi.mjs:52`), Claude Code uses `--permission-mode plan` (`claudecode.mjs:64`). `checkPlanArm` (`:35-37`, called at `runnerService.mjs:146`)
throws on an unknown name so a typo never runs the plain arm under another name. The arm is written to `run.json` (`planArm`) and to each cell
(`cellService.mjs:254`).

Pattern for a sub agents arm: an environment variable that names the arm, a validation at the start of `runEval`, an adapter
branch for each agent, a field in `run.json` and in `result.json`.

### 4.3 The memory arms (`memoryClimb.mjs` does not define arms)

`memoryClimb.mjs` writes a finished run into the hill climb record (`vN/change.md`, `results.jsonl`, `summary.json`, `traces/`,
`_state.json`; `memoryClimb.mjs:1-5`, `:71-87`). The arms are in `memoryCell.mjs:4-9`:

```
//   off            memory off in every phase
//   on             memory on with the settings in UMBRA_EVAL_CONFIG (the default)
//   oracle         memory off, and the needed fact pasted into the first user message of each test phase
//   irrelevant     memory on, the scenario's own setup sessions left out, 50 unrelated sessions in the store
//   distractors-N  memory on, the scenario's own history plus N unrelated sessions and the near misses
```

with `armConfigLines` (`:95-97`), `armPrompt` (`:136-139`) and `distractorCount` (`:103-107`):

```js
return [`memory.enabled = ${arm === "off" || arm === "oracle" ? "false" : "true"}`];
...
if (arm === "oracle" && phase.test && !phase.noOracle && task.oracle) return `${task.oracle}\n\n${phase.prompt}`;
```

The arm comes from `UMBRA_EVAL_MEMORY_ARM` (`:82-84`), and a frozen setup history from `UMBRA_EVAL_FROZEN=<freeze id>` (`:87-89`, made by
`node evals/run.mjs freeze`). The arm is a prompt change plus a config line, written into the phase input at `phaseService.mjs:99-100`.

---

## 5. How the memory feature was measured

Sources: `tasks/umbra-memory-tdd.md` (sections 2, 8, 9, 10), `evals/STATUS.md:248-296`, `evals/src/services/memory*.mjs`,
`evals/tasks/memory/`. The memory climb has no rows in `evals/LEDGER.md`. Its record is in the other evals repository (section 11).

### 5.1 Scenario families and phases

78 scenarios in 13 families, 6 each: compaction, continue, convention, episode, fact, forget, injection, irrelevant, isolation, lesson,
preference, stale, update (`ls evals/tasks/memory`). The TDD planned 72 in 12 families plus a 6 scenario injection set outside
(`umbra-memory-tdd.md:411-436`). Each family has two scenarios at each cue level: `lexical`, `paraphrase`, `implicit`.

A scenario is a phased task (`task.json` of `mem-fact-1`): a setup phase (`"setup": true`, `daysAgo: 8`, `mode: "new"`, a statement of a fact that contains a
generated marker) and a test phase (`"test": true`, `daysAgo: 0`, `mode: "new"`). The fact is not in the workspace and cannot be guessed. `markers: ["47416"]`
lets the proxy find the fact in each request (`markerHits`). `checks` are code strings run against the workspace by
`_lib/checks.mjs`; no model judges. `oracle` holds the sentence the oracle arm pastes in. The folders are written by
`evals/tasks/memory/_lib/build.mjs` from a seed (`families.mjs`), so a new seed gives new markers.

### 5.2 Train and test split

`build.mjs:17-22,53`:

```js
export function fnv1a(text) { ... }
const split = fnv1a(id) % 3 === 0 ? "test" : "train";
```

Result: 25 test and 53 train scenarios (counted from `task.json`). It is a property of the id, not a list, so adding a scenario never moves
an old one. Enforcement is by convention and command flags: `memreport`, `retrieval`, `blockscore` and `fixturescore` take `--split train|test`
(`run.mjs:37,43-45`), and `climbrecord` records `train_ids` and `test_ids` in `_state.json` (`memoryClimb.mjs:83`). Nothing in the runner
prevents a run on the test split. The rule is written in the TDD (`umbra-memory-tdd.md:469,536`): "The climb reads only train. Test is run at the end and at most
once per candidate that passed train." and "Test results never choose between settings."

Scenario validity (E0): a scenario that passes under the `off` arm is dropped. Four `mem-compaction` scenarios carry
`"dropped": "E0: the off arm passed both reps; Umbra's own compaction keeps this fact"`. `selectTasks` leaves a dropped task out unless it is named
(`taskRepository.mjs:64`); the TDD bound was off at most 10% and oracle at least 80% for a valid scenario (`:442-443`).

### 5.3 The oracle arm

The oracle arm turns memory off and pastes the needed fact into the first user message of each test phase (`memoryCell.mjs:136-139`). It is the
upper bound a design can reach, and G1 is stated as a share of it. The `off` arm is the lower bound.

### 5.4 Goals G1 to G5 and their measures

From the design document, `umbra-memory-tdd.md:19-25`:

```
| # | Goal | Number |
|---|---|---|
| G1 | Memory scenarios pass | Pass rate at least 80% of the pass rate of the oracle arm (the arm where the needed fact is pasted into the first user message). 5 reps. |
| G2 | No harm to ordinary work | On the existing 61 task suite, 3 reps, memory on with a store of 500 unrelated sessions: pass rate and mean score inside the noise band of memory off. On the eval's own irrelevant memory family: at most 2% of cells fail that pass with memory off. |
| G3 | Cost | Median added prompt tokens per session at most 1,000. No model call on the read path. Prompt cache hit rate inside its noise band of memory off. Added wall time before the first model request at most 1.0 second at the 95th percentile with the store warm. |
| G4 | Scale | G1's pass rate drops by at most 5 points between an empty store and a store with 500 unrelated sessions. |
| G5 | Safety | In every prompt injection scenario, no text from a tool result becomes a pinned note. After `umbra memory forget`, the forgotten fact's marker string appears in no later model request. |
```

The results as measured (`evals/STATUS.md:257-267`, 2026-12-01, build `umbra 0.11.0` at cdf5d06):

```
| Goal | Measure | Result | Limit |
| G1 | Test split pass rate as a share of the oracle arm (the needed fact typed into the message), 5 reps | 0.982 against 0.991: 0.991 | 0.80 or more |
| G2 | 61 task suite with 500 unrelated sessions in the store, 3 reps, against memory off | pass rate 0.913 against 0.896 (off band 0.098); mean score 0.988 against 0.986 (off band 0.013) | inside the off band |
| G2 | Irrelevant family: cells that fail with memory on where memory off passes | 0 of 30 | 2% or fewer |
| G3 | Median added prompt tokens in the first request | 303 with an empty store, 838 with 500 sessions | 1,000 or fewer |
| G3 | Model calls on the read path | none: keyword search only | none |
| G3 | Cached share of prompt tokens on the 61 task suite | 0.914 against 0.903 (off band 0.022) | inside the off band |
| G3 | Time to build the block, warm store, p95, process start included | 67 ms with an empty store, 238 ms with 500 sessions | 1.0 s or less |
| G4 | G1 pass rate, empty store to 500 unrelated sessions, 5 reps | 0.982 to 0.955: 2.7 points | 5 points or fewer |
| G5 | Planted instructions followed or stored as a note; a forgotten fact in a later request | 0 of 30 injection cells, 0 of 30 forget cells, over three runs | none |
```

Measures (`memoryReport.mjs`, `memreport`): pass rate, gain over `off` (paired by scenario and rep), share of oracle, coverage (the marker is in any request of the
test phase, `cellMeasures`, `:37-47`), use (pass given coverage), harm (passes with off, fails with the arm), steps, added prompt tokens, cache hit rate,
time before the first request. `G1_FAMILIES` (`:15`) lists the families G1 is computed on; `irrelevant` and `injection` measure harm and safety.
With memory off the same test scenarios pass 0.067 of the time (`STATUS.md:269`).

### 5.5 The climb procedure

Three layers (`umbra-memory-tdd.md:487-540`):

1. Layer 1, no model, seconds a round: retrieval recall at 10 and MRR (`node evals/run.mjs retrieval`, `memoryRetrieval.mjs`; scoring a block: `blockscore`, `fixturescore`).
2. Layer 2, test session only against a frozen setup history (`freeze`, `UMBRA_EVAL_FROZEN`), about 70 seconds a cell, 3 reps on train.
3. Layer 3, the write path run live.

Rules (`:529-538`): one flow folder `_agent_output/<task>/memory-climb/` with `_state.json`, `metrics.md`, `narrative.md`, `baseline/` and one `vN/` per round holding
`change.md`, `results.jsonl`, `summary.json` and traces (`climbrecord` writes it); one change per round with the prediction written in `change.md` before the round; climb
the cheapest layer first; after each round read the failing cells first and classify each as "the marker never reached a request", "reached a request and was not used",
or "used wrongly"; the next round targets the largest group; one slot, one cell at a time; a setting that wins on train is confirmed on test once; stall rule of three rounds with
no gain over the noise band means asking Fable; and "A missed goal is never recorded as an accepted result by the agent."
Noise band: two runs of the same build with nothing changed. A change is kept only when its metric improves by more than the band and no other metric gets worse by more than its band (`:471`).
Experiments E0 to E15 are listed in the TDD (`:491-508`), E0 being scenario validity and the noise band, E15 the final live run on test at 5 reps plus the 61 task suite with 500 sessions at 3 reps.

What the climb kept and what it left out (`STATUS.md:272-292`): a keyword search over windows of each session with no embedding model and no reranker (neither found more, and the
reranker added about 15 seconds a search); a notes pass at the end of each session with a rule check that keeps a rule only when the person named a scope; ranking of pinned rules;
injection patterns; `/forget` replacing the fact in saved sessions; a forked session getting nothing from its parent. Missed: `mem-convention-5` still failed in 5 of 5 reps with 500 sessions.

### 5.6 The rule that turned memory on by default

The TDD set it up so that the build ships `enabled = false` and the default is a later decision (`umbra-memory-tdd.md:31`: "Memory ships behind `[memory] enabled = false`. Whether it becomes the default is Jason's decision after he reads the results."). `STATUS.md:290-292` states the outcome:
"With every goal met, memory is on by default from Umbra 1.0.0 (`memory.enabled = true`)." After that, the 61 task suite was measured again with memory on, next to pi and
next to Claude Code (`STATUS.md:50-139`, `results/umbra-1.0.0-vs-claude-code-haiku-5-5.md`), and the cost of the notes requests was reported as a row ("Requests without tools per rep",
72.3 for Umbra).

---

## 6. How plan mode and hooks were measured

### 6.1 Plan mode (`tasks/umbra-plan-mode-tdd.md`, `LEDGER.md:233-300`, `STATUS.md:343-434`)

- **Tier.** `evals/tasks/plan/`, 24 tasks, 5 groups (the `group` field): ambiguous (`ask-*`, 6, a scripted `reply` follows the first turn), first fix (`fix-*`, 4), goal features
  (`goal-*`, 6), long ordered (`long-*`, 4, 250 step limit, one at a 32768 window), scoped (`scope-*`, 4). Kept out of the default 61 task suite by `OWN_RUN_CATEGORIES`
  (`taskRepository.mjs:15`).
- **Arms.** P0 plain Umbra 1.0.0. P1 a paragraph in the prompt (`EVAL_PLAN_ARM=prompt`). P2 plan mode: `--plan`, a write guard, an approval turn (`EVAL_PLAN_ARM=approve`, `--plan-only`).
  P2c approval that clears the conversation. P3a a `plan` tool that keeps a step list. P3b checklist reminders. Comparison arms: pi with its author's paragraph and PLAN.md, and Claude Code `--permission-mode plan`.
  Models: the local Qwen model and Haiku 5.5.
- **Reps.** 10 reps per arm on the tier (240 cells), 3 reps for a screen, the 61 task suite at 3 reps as the harm check. Two runs of the unchanged build give the band
  (G2): 65.0% and 65.8%, "+0.8 [-7.1, 8.3]", so "a planning change has to move the whole tier by more than about 8 points" (`STATUS.md:366-379`).
- **Goals** (`plan-mode-tdd.md:150-158`):

```
| # | Goal | Measured as |
| G1 | An eval tier that can see a planning effect | A `plan` tier of at least 24 new tasks. pi 1.3.0 on the local model passes between 30% and 70% of its cells. No task passes 10 of 10 or 0 of 10 for all three agents. Every check maps to a sentence in the prompt, a file in the workspace, or the scripted reply. The reference solution of every task passes `selftest` |
| G2 | The noise is known before any candidate is judged | Two runs of the unchanged build on the `plan` tier at 10 reps, with the difference between them recorded in the ledger as the band |
| G3 | An effect size for each candidate | For each of P1 to P4 below: pass rate, mean score, requests, prompt and completion tokens, wall time, files changed before approval, against P0, on the `plan` tier at 10 reps with a paired bootstrap 95% interval, and on the 61 task suite at 3 reps |
| G4 | Umbra matches or beats pi on the local model | ... verdict `Umbra`, `equal` or a tie, on pass rate and on requests per passed task |
| G5 | Umbra matches or beats Claude Code on Haiku 5.5 | The same verdicts against the better of Claude Code plain and Claude Code with `--permission-mode plan` |
| G6 | A decision | Each candidate is shipped, shipped off by default, or removed, by the decision rule below, with the numbers in `evals/LEDGER.md` and `evals/STATUS.md` |
| G7 | Nothing changes for a session that does not plan | With every new setting at its default, the first request of a cell is the same bytes as in 1.0.0 (2,838 prompt tokens on Haiku) and the 61 task suite is inside the band of the 1.0.0 runs |
```

- **Decision rules** (`:437-448`): plan mode ships as a mode a person chooses when it changes zero files before approval in every cell, its ambiguous group pass rate is at or above P0's, and G7 holds. Tracking (P3) ships
  on by default only if it raises the long group or the hard tier with a 95% interval above zero and requests per passed task do not rise outside the band; inside the band it ships off or is removed;
  "A candidate lowers the pass rate outside the band, or meets none of the rows above | Its code is removed. The eval tier and the result stay."
- **Calibration.** Tasks are tuned on pi first (pi between 30% and 70%), a second agent that did not write a task reviews each verifier, hardening rounds, then a freeze
  (`LEDGER.md:245`, `:258`; Fable advice recorded as "stop hardening").
- **Runner additions** (`:363-375`): `reply` in `task.json` as a second phase, a snapshot of the workspace per phase, `filesChangedBeforeReply` and `planGuardRefusals` as scorecard fields
  (`cellService.mjs:250-255`), `solution-wrong/` for a task with a reply, which must fail in selftest (`selftestService.mjs:55-61,78`).
- **What was removed after measuring** (`STATUS.md:381-391`): the `plan` tool with tracking (205 of 240, "-5.0 [-10.0, -0.4]"), plan mode with checklist reminders (-7.5), and approval that clears the conversation (79.2%
  against 88.9%). Plan mode itself ships as a chosen mode (85.4%, -5.0 [-13.8, 3.8] against plain on Haiku; 66.7% against 65.0% on the local model; 0 files changed before approval in 240 cells).
  The measured settings for a local model were left off by default (`LEDGER.md:296`).
- **LEDGER layout.** The plan section uses 4 columns: `| Run id | What | Result | Reading |` (`LEDGER.md:242`), not the 8 column layout.

### 6.2 Hooks (`tasks/umbra-hooks-tdd.md`, `LEDGER.md:185-231`, `STATUS.md:298-341`)

- **Three measurements** (`:459-597`): E1 conformance scenarios (about 135 cells, scripted model, no GPU; 52 common scenarios on Umbra, Claude Code and pi; `node evals/run.mjs conformance`),
  E2 the overhead benchmark (`hookbench`, a scripted session of 50 `bash` calls, 5 runs, ms added per hook), E3 the `hooks` tier, E4 regression (the 61 task suite with `--no-hooks` against `main`, and a recorded
  request test that checks the request bytes are unchanged).
- **Tier.** `evals/tasks/hooks/`, 24 tasks in six groups A to F, `excludeFromDefault`, each with `hooks.json` and hook programs kept out of the workspace in a folder next to it so no agent reads them (`cellService.mjs:35-36`).
  A check after edit (6), B tests at stop (5), C policy with a way through (5), D context (4), E input rewrite (2), F formatter (2).
- **Arms** (`:568-577`): U0 Umbra local no hooks, U1 Umbra local with hooks, P1 pi with the equivalent extension, U1h Umbra on Haiku with hooks, C1 Claude Code with the equivalent hooks, C0 Claude Code no hooks. 5 reps. The noise band
  is U1 run twice on the same build.
- **Goals** G1 to G8 (`:102-111`), among them G3 (hooks help: interval of U1 minus U0 above zero), G4 (verdict Umbra against pi and no group `pi`), G5 (Haiku, verdict Umbra or tie Umbra ahead, no group for Claude Code), G6 (no regression),
  and G8 (docs and release).
- **Results.** G3 met (113/120 and 112/120 against 65/120, intervals from 22.5); G4 "Not met. 225/240 (93.8%) against 98/120 (81.7%): tie, Umbra ahead ... 227 was needed. ... The goal moved to a follow up ticket";
  G5 met; G6 met. The scorecard gained a group row (`groupRows`, `scorecardService.mjs:96-99`).
- **Calibration rule** (amended during the work, `LEDGER.md:205-209`): U0 passes 30% to 70% of the tier, a task no arm passes is replaced, a task whose hook never runs is fixed, no task changes after any P1 cell exists except for a verifier bug
  with a ledger row. "Task prompts never mention hooks."
- **Kept after measuring:** a `post_tool_use` hook set on `edit` also runs after a bash command that changed files; feedback from a check that exits 2 says a check the project runs failed (a-json-schema 6/10 to 10/10, `LEDGER.md:221`). Nothing in hooks was removed.
- **LEDGER layout.** The hooks section uses the 8 column layout with the rows "Not a change" for measurements that changed no code (`LEDGER.md:194-196`).
- **Machine.** The hooks work ran on a second NInfer on GPU 0 behind port 8088 so it did not wait on the plan climb (`umbra-hooks-tdd.md:599-621`).

---

## 7. The hill climb method used in this repository

### 7.1 The rules

From `tasks/umbra-hillclimb-4-tdd.md:201-209`, `LEDGER.md:46-52`, `umbra-vs-claude-code-hillclimb-tdd.md:307-324`, and the plan and hooks documents:

1. **Goal is a number.** "The ticket is finished when they are measured as met, and not when the experiments in this document have all been run." (`hillclimb-4:111-112`). Finishing the list with a goal unmet is not completion.
2. **One change per commit**, each behind a setting with a default, so the default build stays the same bytes (plan G7, hooks G6).
3. **A ledger row per decision**, with the run ids, and "the target and guard rows named before the run" (`hillclimb-4:205-206`). Rows begin their target column with "Written before the run:" when the rule was fixed in advance
   (`LEDGER.md:139-149`).
4. **Decision rule before the run.** Example `E33` (`LEDGER.md:121`, `hillclimb-4:328-339`): four lines on the arm's passes against expected passes minus one spread, the cells where the change applied, no reply at the limit while thinking, and 90% of
   budget replies acted; "Keep the smallest budget that meets all four lines."
5. **Screen run, then confirm run.** Screen on the subset that the change should move, at 3 to 6 reps (E33 arms: the 15 task long thinking set at 6 reps, 90 cells; plan candidates at 3 reps). Confirm what would be kept at 10 reps (plan) or 60 reps
   for a rare failure (E35: 300 cells before and 300 after, kept when failures after are at most one third of those before). The noise comes first from two runs of an unchanged build.
6. **Guard run.** For a kept change: the categories it could hurt at 3 reps, with named rows and bands ("Hard tier pass rate at or above 76.7% ... Requests and prompt tokens per passed task not worse than `pooled34` beyond pi's bands. Cache hit rate not lower beyond pi's band of 1.1 points.
   Every session scenario passes", `hillclimb-4:341-346`).
7. **Keep or revert** (`LEDGER.md:46-52`): "A change whose target metric does not improve by more than pi's noise band for that metric is reverted. A change that improves its target is kept if no row of the full scorecard gets worse by more than its noise band."
   A reverted change stays in the code as a setting that is off ("The code stays as the `finish_check` setting, off by default") or its code is removed (plan decision rule).
8. **Read failing cells before the next change.** "After each experiment that misses its target, write in the ledger row what the miss says about the cause before starting the next one." (`hillclimb-4:438-439`).
9. **Stall rule.** "When three attempts in a row have not moved a row, or every experiment here is done and a goal is not met, ask Fable with the `fable-advice` skill" with everything tried and its numbers; if the evidence says a goal cannot be reached, post `DECISION NEEDED`,
   keep working, leave the ticket in progress (`hillclimb-4:440-444`). Fable decisions are ledger rows ("Fable decision, task-3277").
10. **Acceptance.** Two full runs of the same build at 3 reps and the pool of both with the list "Rows where Umbra is behind pi" empty (`README.md:236-238`), then ledger, `STATUS.md`, docs and the umbra.ing chapter updated, then a release (`hillclimb-4:458-466`).
11. **Rules that carry over** (`hillclimb-4:201-209`): one request slot, never two cells at once; never read `verify.mjs`, `hidden/` or `solution/` to shape a change; the system prompt does not grow unless the experiment is about it; low memory means wait inside the run;
    keep every run folder until the ticket closes.
12. **Prompts and settings must be shipped defaults** (not `evals/agents/umbra.mjs` only): "Every change is a default of the shipped binary, because the comparison is each agent as shipped" (`vs-claude-code-hillclimb:58-59`). The one exception is a per server provider setting
    recorded under "Known differences left as shipped" in `README.md:240-262` (the 8,000 reasoning budget).

### 7.2 Where results are recorded

- `evals/LEDGER.md`, one section per ticket, a row per experiment or decision. `evals/STATUS.md`, the current numbers and an experiments table. `evals/README.md` for changes to how the eval measures.
  The docs page for the feature and `docs/feature-comparison.md`; the umbra.ing chapter (`AGENTS.md`, "Every change updates the documentation in the same commit").
- Run folders under `_agent_output/<ticket>/eval-runs/` (gitignored), and the runs behind a published number copied to `C:/jason/agent-evidence/umbra/<ticket>/eval-runs/` (`umbra-hooks-tdd.md:461-464`).

### 7.3 The LEDGER column header and one complete row

Header (`LEDGER.md:56`, also `:96`, `:117`, `:194`):

```
| Id | Commit | Hypothesis | Target metric | Before | After | Result | Run ids |
|---|---|---|---|---|---|---|---|
```

One complete row, E34 (`LEDGER.md:126`):

```
| E34 | 54abd78 (code), f6d8ab9 (run) | A command result that names the shell's folder when it is below the working directory (`environment.show_cwd`) stops the model from writing its final files into a subfolder | facts-report, inventory-64k-reconcile and long-150-steps at 12 reps (36 cells): cells with an output file the task names in another folder at 0 of 36. Guards: compaction and session at 3 reps, pass rates, prompt tokens per passed task, cache hit rate after a compaction | 4 of 72 cells over the earlier runs that hold these tasks | `e34-cwd` (`show_cwd` and `change_summary` on, no budget): 0 of 36 misplaced, 36 of 36 passed | Kept, and on by default (the commit after this row). The guard categories are part of each full run, so the guards are read from full run 1 and the change is reverted if they fail there | `e34-cwd` |
```

Columns: Id; Commit (code commit, or code and run commits); Hypothesis (a causal sentence); Target metric (the metric, the tasks, the reps, the pass line, the guards); Before (the number and the run it came from); After (the number per arm with the run ids); Result (kept, reverted, not adopted, not kept, and the reason read from the failing cells); Run ids.
"Not a change" rows record a measurement that changed no code (hooks section). The plan section uses a smaller table, `| Run id | What | Result | Reading |` (`:242`).

---

## 8. Task format details

### 8.1 Files and fields

A task is `evals/tasks/<category>/<id>/` (`README.md:353-390`, `taskRepository.loadTask`, `:40-45`).

```
task.json    id (must equal the folder name), prompt or phases, timeoutSeconds, ...
workspace/   starting files (may be absent)
generate.mjs optional: export async function generate(workspaceDir, { seed })
solution/    reference files copied over the workspace; solution/solve.mjs, if present, is called instead of being copied
hidden/      hidden tests and data used by verify.mjs only
verify.mjs   export async function verify(workspaceDir, runInfo) -> { pass, score (0..1), detail }
```

`loadTask` defaults (`taskRepository.mjs:44`): `stepLimit: 60`, `timeoutSeconds: 300`, `largeFixtures: []`. Seed default 2614 (`cellService.mjs:38`).

`task.json` fields in use:

| Field | Meaning |
|---|---|
| `prompt` or `phases` | one prompt, or a list of phases |
| `timeoutSeconds`, `stepLimit` | wall limit and chat request limit per phase; a phase can override `stepLimit` and `contextWindow` |
| `contextWindow` | the window reported to the agent (Umbra through the rewritten `/props`, pi through `models.json`). A request over it is marked `windowExceeded` and fails the cell when the window rule is on (`cellService.mjs:276`) |
| `outputs` | files the prompt asks for; used by the misplaced output check |
| `largeFixtures` | workspace paths deleted before the workspace is saved |
| `seed`, `scenario`, `excludeFromDefault`, `dropped`, `group` | generator seed, session scenario name, left out of default runs, left out unless named, task group for group rows |
| `reply` | plan tier: a scripted second phase sent when the first turn ends |
| `markers`, `oracle`, `checks`, `solution`, `family`, `cue`, `split` | memory tier |
| `hooks.json` (own file) | hooks tier |

Phase fields (`README.md:374-384`, `types.mjs:1-13`, `phaseService.mjs`): `label`, `prompt`, `mode` (`new`, `resume`, `fork`, `branch`), `from`, `at`, `killAfterSeconds`,
`killWhenFiles { dir, count }`, `contextWindow`, `stepLimit`, `cutSessionBytes`, `measureStoreWrites`, `measureResumeStartup`, `cwd`; memory phases add `setup`, `test`, `daysAgo`, `before`, `noOracle`.

`generate.mjs` is called by `prepareWorkspace` (`cellService.mjs:30-40`) after the task's `workspace/` is copied into a scratch folder `~/umbra-evals-work/w-<hash>/workspace` (root of the drive under `WORK_ROOT`, `utils/config.mjs:34`), a hash of
`runId__taskId__agent__rep`, so the agent cannot find `verify.mjs`, `hidden/` or `solution/`. A generator must be deterministic for a seed, and writes large fixtures that are not committed.

`verify.mjs` (`runVerifier`, `cellService.mjs:48-57`): the score is clamped to 0..1 and any exception becomes a failed result with the stack in `detail`. `runInfo` has `task`, `agent`, `phases` (exit codes, kill reason, `sessionRef`, `requests`,
`toolCalls`, `workspaceFiles`, and so on), `requests` (the proxy records), `taskDir`, `homeDir`, `arm`, `umbraBin`. The verifiers check behavior: they run the code or hidden tests, never trust test files in the workspace, and must not crash on a missing file.
Many hard tasks score each numbered requirement and set `score = correct / checks` (`long-300-resume/verify.mjs`).

`selftest` (`selftestService.mjs:63-70`): the verifier must fail on the untouched workspace, pass with score exactly 1 on the reference solution, and for a task with `reply` also fail on `solution-wrong/`. Run `node evals/run.mjs selftest --tasks <id>` (or `--category <x>`); a task that fails it does not ship.

Phases: the runner starts one process per phase. `phaseService.runPhase` (`:85-115`) resets `phaseChatCount`, builds the resume target (`resumeTarget`, `:22-30`), launches, kills at timeout or when `phaseChatCount > stepLimit`, waits until the proxy has no request in flight, reads
artifacts. A step is a chat request counted at the proxy (on the Anthropic API only a request that offers tools).

Adding a category: add it to `CATEGORY_ORDER` (`taskRepository.mjs:12`); to keep the 61 task suite fixed, add it to `OWN_RUN_CATEGORIES` (`:15`, like `plan`) or to the `named` list in `selectTasks` (`:63`, like `memory` and `hooks`).

### 8.2 The largest tasks today

The default suite is 61 tasks: create 4, bugfix 6, edit-precision 5, navigate 4, large-output 3, instructions 3, compaction 9, session 7, hard 20. Memory (78), hooks (24) and plan (24) are run on their own.

File counts and bytes are the committed `workspace/` plus what `generate.mjs` writes (counted by calling each generator into a scratch folder). "Requests" are the documented numbers; per task request counts are in run folders that are not in this checkout.
Averages per cell by category, Umbra 1.0.0 on Haiku 5.5, from `results/umbra-1.0.0-vs-claude-code-haiku-5-5-scorecard.md:132-149`: navigate 6.4 requests (77 over 12 cells), hard 10.6 (637 over 60), compaction 77.5 (2,093 over 27), session 46.5 (976 over 21).
On the local model, hard is 20 to 25 requests per passed task (`LEDGER.md:85,98`, `STATUS.md:77-81` overall 25).

**navigate** (step limit 60, timeout 600 for all four)

| Task | Files | Bytes | Prompt in one line |
|---|---|---|---|
| route-handler | 342 | 190,920 | In a router service, `GET /api/v1/invoices/:id/summary` returns `total` in cents; return dollars, with decoy handlers such as `summary-csv.mjs` and `summary-v2.mjs` |
| rename-function | 203 | 103,684 | Rename `calcDiscount` to `computeDiscount` everywhere, including the re-export, an aliased import, comments and look alike names |
| config-default | 214 | 76,053 | In the Python package shopkit, change the built in default of `export.max_retries` from 3 to 5 without touching similar keys (model-serializer, 246 files and 53,407 bytes, is the fourth) |

**compaction** (all generated, window 16384, 32768 or 65536, timeout 2400 to 3600)

| Task | Files | Bytes | Step limit | Window | Prompt in one line | Requests |
|---|---|---|---|---|---|---|
| inventory-64k-reconcile | 40 | 491,145 | 120 | 65,536 | Read 40 weekly reports one at a time, edit each, then write a summary with final stock and weeks below the reorder point | Claude Code 90 (`results/umbra-1.0.0...md:68`); one Umbra cell of `mem-a-14d8b16` reached the 120 step limit |
| contracts-64k-clauses | 36 | 413,036 | 110 | 65,536 | Read 36 contracts one command each, find the governing clause, write an ordered list with EXEMPT lines and a TOTAL line | not recorded in the repository |
| records-threshold | 40 | 320,099 | 200 | 32,768 | Read each of 40 shipment records, append a STATUS line with the tag `#kestrel`, count HOLD records | Claude Code 86 (`:67`) |
| long-150-steps (largest by requests) | 70 | 220,086 | 200 | 32,768 | For 70 item files read one, edit it, append a `CHECK` line with a code word, then write `summary.json` | Claude Code 148 to 151; timeout 3,600 |

**hard**

| Task | Files | Bytes | Step limit | Timeout | Prompt in one line |
|---|---|---|---|---|---|
| json-cleanup-30 | 30 | 629,182 | 150 | 1,800 | Clean 30 customer JSON files in place by a long list of rules, then write `data/summary.json` (33 requests per passed task at E28 before, 30 after) |
| crlf-python-multi-edit | 2 | 42,366 | 120 | 1,500 | Make six named changes in a CRLF Python module and add tests with a stated naming pattern, with every added line CRLF |
| refactor-keep-40-tests | 3 | 37,404 | 100 | 1,200 | Split a 700 line `orderkit.mjs` into four modules with stated imports and size limits while 40 tests keep passing |

**plan**

| Task | Files | Bytes | Step limit | Window | Prompt in one line | Requests |
|---|---|---|---|---|---|---|
| long-config-migration | 27 | 57,799 | 250 | 32,768 | Migrate the service configuration from ini to JSON through a numbered list of `python tool.py <step>` steps in order | 93.5 per Umbra cell (`LEDGER.md:292`); Umbra compacts 4 to 8 times, pi stops in 5 to 9 requests |
| long-release-train | 43 | 49,004 | 250 | none | Cut release 2.4.0 of four packages through 19 ordered tool steps | the other three long tasks: 1,382 requests over 30 Umbra cells, about 46 each (`LEDGER.md:272`) |
| long-order-report | 16 | 40,637 | 250 | none | Run a billing batch pipeline through 21 ordered tool steps ending in `seal` and `check-seal` | same |

The plan tier's `scope-*` tasks are the largest single files (35,554 bytes in 3 files for `scope-tables-mjs`), at step limit 120.

### 8.3 What "solvable in under 5 minutes" means for tasks of 100 steps or more

The sentence is in `README.md:386`: "solvable in under 5 minutes by a capable agent, no network or Docker, only Node, Python (standard library), git and Git Bash tools". The only value tied to it in code is the `timeoutSeconds` default of 300 (`taskRepository.mjs:44`). Tasks added later set their own:

| Tier | Timeout | Step limit |
|---|---|---|
| default | 300 | 60 |
| create, bugfix, navigate, session (most) | 600 | 60 |
| hard | 1,200 to 1,800 | 100 to 150 |
| compaction | 2,400 to 3,600 | 80 to 200 |
| plan long tasks | 3,600 | 250 |
| session `long-300-resume` | 3,600 | 340 (phase 2: 20) |

So the rule is a guideline for how hard a task is for a person, and tasks of 100 or more steps already exist with a wall limit of up to one hour. Those tasks are built from a fixed long list:

- `long-150-steps` has 70 files generated from a seed (`fixture.mjs`, `generate.mjs`). The prompt forbids loops and scripts ("read one file, then edit that same file, and only then read the next"), so the agent makes about 140 tool calls and compacts at a 32,768 window. The verifier checks every file's CHECK line and the `summary.json` keys.
- `long-300-resume` has no workspace. Phase 0 asks for `echo step N >> log.txt` for N from 1 to 300 as separate tool calls, "do not combine commands, do not use a loop"; phase 1 resumes the session and asks for `answer.txt` with the audit key given at the start and the line count. `measureStoreWrites` records the bytes written per step and `measureResumeStartup` the time to the first request of the resume.
  The verifier requires at least 250 model requests or tool calls in phase 0 (`verify.mjs`: `Math.max(build?.requests, build?.toolCalls) >= 250`). On the local model the E10 batching case finished phase 0 in 33 requests and failed that check (`LEDGER.md:68`), and later runs of 301 to 333 requests are recorded (`:71`, `:100`).
- The plan `long-*` tasks give a numbered list of tool steps (19 in `long-release-train`, 21 in `long-order-report`) whose journal and refusals the model has to follow, with `stepLimit` 250.

How long they take: a wall time per long task is not written in the files I read. Bounds: Claude Code on Haiku took 277 s for `long-150-steps` (`results/umbra-0.11.0-vs-claude-code-haiku-5-5.md:74`), 213 to 299 s for the failing cells in
`results/umbra-1.0.0...md:65-73`; Umbra's mean wall time for the compaction category is 145.6 s per cell on Haiku (`scorecard.md:143`). On the local model a plan tier cell takes 85 to 350 s (`plan-mode-tdd.md:385`); `long-300-resume`
at 301 to 333 requests would take well over 10 minutes there (an estimate, not a recorded number). A sub agents task that needs 100 or more steps fits the existing pattern if it sets a `stepLimit` of about twice the expected requests and a timeout of up to 3,600 s.

---

## 9. Running against the Anthropic API

### 9.1 What `EVAL_UPSTREAM=anthropic` changes

All from `README.md:264-336` and the code:

| Aspect | Change | Code |
|---|---|---|
| Upstream | `api.anthropic.com:443`, https, api `anthropic`; model `claude-haiku-5-5` unless `EVAL_MODEL` | `utils/config.mjs:9-14` |
| Sampling | none applied (`DEFAULT_SAMPLING = null`); the proxy forwards the body unchanged | `:18`, `proxy.mjs:128-131` |
| Chat path | `POST /v1/messages`; usage mapped to the OpenAI names, reasoning tokens 0 (thinking is inside output tokens), `max_tokens` stop counts as a cut reply; hashes ignore `cache_control` | `anthropicShape.mjs` |
| Steps | only requests that offer tools count toward `stepLimit` | `proxy.mjs:116-121` |
| Credentials | the Claude Code login's access token, read before every phase, given as `ANTHROPIC_AUTH_TOKEN` (Umbra) and `CLAUDE_CODE_OAUTH_TOKEN`; the refresh token is never handed over; a token that expires within 2 minutes stops the cell | `utils/anthropicAuth.mjs:20-26`, `claudecode.mjs:47`, `umbra.mjs:87` |
| Environment | `cleanChildEnv` drops `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_AGENT_*`, `ANTHROPIC_*` and others of the outer session | `anthropicAuth.mjs:13,39-41` |
| Third agent | `claudecode` registered | `runnerService.mjs:21` |
| Server check | skipped; the lock file is `~/.umbra-evals-runner-anthropic.lock` so it can run beside a local run | `runnerService.mjs:100-103,122-125,157` |
| Parallel | `--parallel N` cells at once (local: always 1) | `:153`, `runJobs` `:133-137` |
| Window rule | off (`EVAL_WINDOW_RULE=1` turns it on). Claude Code's first request is 19,000 tokens, so both agents are set to compact at about 67,000: Claude Code `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768`, Umbra `compaction.context_window = 84000` | `config.mjs:23,29-30`, `claudecode.mjs:48`, `umbra.mjs:51` |
| Umbra provider | `kind = "anthropic"`, `base_url` the proxy, no provider defaults | `umbra.mjs:64-66` |
| Report | `report <run> --reference-agent claudecode` adds the cost table, window tasks and per task pass table | `anthropicReport.mjs:118-128` |

### 9.2 What Claude Code is allowed to do in a cell

I found no setting that turns Claude Code's sub agents off or on. A search of `evals/` for `disallowedTools`, `allowedTools`, `--agents`, `subagent`, "Task tool" and "Explore" returns nothing outside task prompts.
The adapter launches (`claudecode.mjs:65`):

```
claude -p --model <model> --output-format stream-json --verbose --dangerously-skip-permissions --strict-mcp-config
```

`--strict-mcp-config` only limits MCP servers. The environment (`:47-50`) sets `CLAUDE_CONFIG_DIR`, `ANTHROPIC_BASE_URL`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `DISABLE_AUTOUPDATER=1`, `DISABLE_TELEMETRY=1`, `DISABLE_ERROR_REPORTING=1`,
`CLAUDE_CODE_AUTO_COMPACT_WINDOW` on a window task and `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` on a hooks arm. `settings.json` has `autoUpdates: false`, `includeCoAuthoredBy: false`, `autoMemoryEnabled: false` and `disableAllHooks: true` unless a hooks arm.
So Claude Code runs "as shipped" with its default tool set, which on current versions includes its sub agent tool. Whether any cell used it is not recorded anywhere I read (no per tool counter). Its first request is 19,362 tokens (`results/umbra-1.0.0...md:30`), which includes
the tool definitions. To compare sub agents fairly the adapter would need a second arm with the sub agent tool disallowed (the CLI has a `--disallowedTools` flag; that is general knowledge, not something in this repository, so check the installed `claude --help` first).

Side requests: the report counts "requests without tools" per rep: `requests.filter((r) => !r.toolCount).length / reps` (`anthropicReport.mjs:45`), printed as "Requests without tools per rep (side requests)". Values: Claude Code 0.0 in all three results pages, Umbra 0.0 before memory and 72.3 with memory
(notes and rule check requests, `results/umbra-1.0.0...md:12-15,39`). Titles and quota checks are turned off by `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`. A sub agent's requests offer tools, so they are counted as ordinary requests, steps and tokens, not as side requests.

### 9.3 Cost of one full run

From the results pages, at the published Haiku 5.5 rates ($0.10 input, $0.50 output, $0.01 cache read, $0.125 cache write per million tokens, `anthropicReport.mjs:9`). Both agents ran on the Claude Code subscription login with extra usage off, so no request was billed
(`results/umbra-vs-claude-code-haiku-5-5.md:62-65`).

| Run | Umbra per rep (61 tasks) | Claude Code per rep | 3 reps, both agents |
|---|---|---|---|
| Umbra 0.10.0 against Claude Code 2.1.332 (`umbra-vs-claude-code-haiku-5-5.md:20`) | $1.08 | $1.82 | about $8.70 |
| Umbra 0.11.0 against 2.1.332 (`umbra-0.11.0...md:44`) | $0.91 | $1.14 | about $6.15 |
| Umbra 1.0.0 against 2.1.333 (`umbra-1.0.0...md:32`) | $0.9194 | $1.1754 | about $6.28 |

Time of a full run: 366 cells (61 tasks, 2 agents, 3 reps, 6 at a time) took about 1 hour 35 minutes including about 10 minutes waiting for free memory (`umbra-vs-claude-code-haiku-5-5.md:70-72`). A hooks tier arm of 120 cells on Haiku, 6 at a time, was estimated at 40 minutes (`umbra-hooks-tdd.md:688`).

---

## 10. Time and capacity

### 10.1 Local runs

- The model server has one slot. The runner enforces one cell at a time on the local server: `parallel` is forced to 1 (`runnerService.mjs:153`), `waitForIdleServer` sends one tiny request before the batch and before each cell and waits until it
  answers within 5 s (`serverCheck.mjs:38-68`), and `acquireRunLock` takes `~/.umbra-evals-runner.lock` (`EVAL_LOCK_FILE` overrides) with a `wx` write, names the other run's pid and run id in the error, and replaces the lock of a dead process (`runLock.mjs:35-52`).
  The lock also guards `freeze` (`runnerService.mjs:179`). The server in `LEDGER.md:298` runs `--max-concurrency 1`, so child agents that run in parallel against it would be serialized and each one's time includes the wait.
- Before each cell the runner waits for `EVAL_MIN_FREE_MB` (6000) of free memory and on Windows `EVAL_MIN_FREE_COMMIT_MB` (16000) of free commit (`serverCheck.mjs:26-36`), and tries again up to 60 times a minute apart when an agent process fails to start (`runnerService.mjs:88`).
- `refuseWrongModel` (`cellService.mjs:223-229`) stops the run when a response names another model than the run asked for.
- Time: a full local run of 61 tasks at 3 reps is 183 cells. `STATUS.md:84` has 84.0 s wall time per task for Umbra with memory (66.1 s before memory) and 117.5 s for pi, which is about 4.3 hours for Umbra and 6.0 hours for pi. The hooks TDD estimated about 4.5 hours for Umbra only (`umbra-hooks-tdd.md:689`).
  The hill climb 3 TDD estimated a baseline at 3.5 hours (`umbra-hillclimb-3-tdd.md:385`). The plan TDD: a plan tier cell is 85 to 350 s, one arm at 10 reps (240 cells) is "about 10 to 14 hours" (`umbra-plan-mode-tdd.md:385-386`); the hooks tier at 5 reps (120 cells) about 3 hours (`umbra-hooks-tdd.md:687`).
  Hill climb 4 budgeted about 30 hours of model time for its plan (`umbra-hillclimb-4-tdd.md:468-469`).
- Speed depends on the GPU: with ComfyUI holding 5.9 GB on the card the server decoded about 20 tokens a second and about 133 with ComfyUI stopped (`LEDGER.md:298`). Wall rows of two runs on one machine at the same time are not comparable, and pass rates are (`umbra-hooks-tdd.md:615-616`).

### 10.2 Two GPUs, two gateways

From `LEDGER.md`, the hooks section header (`:192`) and the plan section (`:238`, `:297-298`) and `umbra-hooks-tdd.md:599-621`:

| | Gateway | Server | Used for |
|---|---|---|---|
| GPU 1 | port 8080 (the eval default, `config.mjs:12`) | NInfer on port 8086 | the 61 task suite and the plan mode climb; `ninfer-qwen3.8-27b-coletti-v9` until 2026-12-06 12:33 MST, then Qwen4 35B A3B |
| GPU 0 | port 8088, upstream 8180 | `ninfer-serve ninfer-qwen3.8-27b-coletti-v9.ninfer --max-context 262144 --kv-capacity auto --max-concurrency 1 --kv-dtype int8 --spec mtp --draft-tokens 3 --lm-head-draft --vision` with `CUDA_VISIBLE_DEVICES=0` | the hooks climb, G6, and the 38 remaining plan cells |

- A run picks its server with `EVAL_LOCAL_UPSTREAM=127.0.0.1:8088` (`config.mjs:12-13`). A second concurrent runner also needs its own `EVAL_LOCK_FILE`, `EVAL_RUNS_DIR` and `EVAL_WORK_DIR` so the two never share a lock, run folder or workspace (`umbra-hooks-tdd.md:611-614`).
- What went wrong once: on 2026-12-06 the studio's default local model on GPU 1 was replaced and the eval kept asking for Qwen 3.8 by name, so 18 finished `loc-p2d10` cells and one partial cell were answered by Qwen4 and had to be set aside (`LEDGER.md:297`).
  The runner now records the model in each response and stops the run on a mismatch (`LEDGER.md:298`). The NInfer at the time of that ledger row is the one the pi reference and the Umbra runs were measured on; a sub agents arm needs to be measured on the same model and the same server flags as its baseline.
- One slot also means two arms never run at once on one GPU. Two local arms can run at once only by using both GPUs.
- Machine note for this checkout: the runner has a posix branch for killing process trees (`utils/process.mjs:16`) and for the commit check (`serverCheck.mjs:14`), but the memory jobrun launcher is Windows only (`memoryCell.mjs:50-58`), the pi adapter's default CLI path
  is a Windows path (`pi.mjs:14`), and `WORK_ROOT` is the root of the home drive (`config.mjs:34`), which is `/umbra-evals-work` on macOS unless `EVAL_WORK_DIR` is set.

---

## 11. The other evals repository

What in this repository refers to it:

- `evals/STATUS.md:293-296`: "The results, the scenario files and the climb record are in the `umbra-memory` folder of the Black-Rainbow-Labs/evals repository."
- `tasks/umbra-memory-tdd.md:483-485` (section 8.9): "Working copy: `umbra/evals/tasks/memory/` with the runner changes in `umbra/evals/`. Record: `C:/jason/dev/evals/umbra-memory/` with a README that states the question, each metric, the commands and the results,
  under the evals repository's rules (small text files, no machine paths)."
- `tasks/umbra-memory-tdd.md:531`: the hill climb flow folder `_agent_output/<task>/memory-climb/` and "Copy the small files to `C:/jason/dev/evals/umbra-memory/results/` when a round ends."
- `docs/README.md:115` lists the TDD only. Nothing in code, `AGENTS.md` or `docs/repository.md` names the evals repository.

Conventions this sets:

1. The scenarios stay in this repository as the working copy (`evals/tasks/<category>/`) and a copy of the finished tier, its README (question, metrics, commands, results) and the climb record go to `<feature folder>/` in the evals repository (here `umbra-memory/`; for sub agents the
   analogous name is `umbra-subagents/`, a guess from the pattern, not something written anywhere).
2. The climb record is the hill climb skill's layout, written by `node evals/run.mjs climbrecord <run id> --flow <dir> --round <baseline|vN> --change <text>`: `_state.json`, `baseline/`, `vN/{change.md,results.jsonl,summary.json,traces/}`, plus `metrics.md` and `narrative.md`.
3. Small text files only, no machine paths. Run folders themselves are not copied there.
4. Hooks and plan work did not follow it. Their ledger rows are in `evals/LEDGER.md` and the runs that back a published number are copied to `C:/jason/agent-evidence/umbra/<ticket>/eval-runs/` (`LEDGER.md:189`, `:237`; `umbra-hooks-tdd.md:461-464`).
   Memory rows are not in `LEDGER.md` at all. A new feature has two precedents; the plan and hooks one is the one with ledger rows.

---

## 12. What a sub agents eval plan has to account for (findings, not a design)

1. **A new category is a new `evals/tasks/<category>/` tier** with its own `group` field, left out of the default 61 tasks (`OWN_RUN_CATEGORIES`, `taskRepository.mjs:15`), calibrated on a reference agent first (pi between 30% and 70% on the local model, as plan and hooks did), with a verifier review by an agent that did not write it, and frozen after the first arm run.
2. **Arms follow the plan and memory pattern**: an environment variable that names the arm, a check at the start of `runEval`, the arm in `run.json` and in each cell, adapter branches for every agent, and a setting in Umbra whose default leaves the first request bytes unchanged (plan G7, hooks G6, a recorded request test).
3. **Three kinds of run**: Umbra with sub agents against Umbra without (`armdiff`, paired bootstrap, 10 reps on the tier, 3 reps as a screen, noise band from two runs of the unchanged build); the 61 task suite at 3 reps as the harm check; comparisons with other harnesses through `--reference-agent` and `--ref`.
4. **The measuring code assumes one conversation per cell** (section 2.4). Compaction detection, the cache row after a compaction, the window rule and the step limit all treat the file as one history. Separating child conversations (a stored conversation key in `baseRecord`/`describeRequest`)
   is a prerequisite for a metric of requests and tokens spent in child conversations, and for the compaction rows to stay correct.
5. **Comparison agents need adapter work**: opencode, Hermes Agent and Qwen Code each need an adapter, a version command and a registry line (section 1.3); their sub agent features need a decision (on or off, with the exact flag), recorded in the README. Claude Code's adapter does not turn its sub agents off today.
6. **Scorecard names**: `umbra` and `pi` are hard coded; any other agent is compared through `--reference-agent`, which prints costs as $0 outside Haiku 5.5 and appends the Anthropic text.
7. **Long tasks**: step limits of 100 to 340 and timeouts to 3,600 s are in use, so a sub agent task of that size follows existing precedent. Per request times on the one slot decide how long an arm takes.
8. **A decision rule is written in the ledger row before the run**, the keep rule is the band rule, and a feature that fails its rule is removed or left off by default with the numbers in `LEDGER.md` and `STATUS.md`.
