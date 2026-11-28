# Umbra ties or beats Claude Code on every row, on Haiku 5.5 (task-3024)

## Introduction

task-3017 ran the eval suite with Umbra 0.10.0 and Claude Code 2.1.332, both on `claude-haiku-5-5`
([results](../evals/results/umbra-vs-claude-code-haiku-5-5.md)). Umbra passed more tasks and cost
40.7% less, but Claude Code was ahead on seven rows of the scorecard. This document gives the
measured cause of each of those rows, from the Umbra source and from the recorded requests of that
run, and an opening plan to close each one.

The goal is a number, so the plan is a means. The work is done when a fresh full run shows no row
where Claude Code is ahead of Umbra outside the noise band, and the rows Umbra won in task-3017 are
still won. The model stays `claude-haiku-5-5` for every measurement.

```mermaid
flowchart LR
  subgraph Eval
    R[evals/run.mjs] --> P[measuring proxy]
  end
  U[umbra binary under test] --> P
  C[claude 2.1.332] --> P
  P --> A[api.anthropic.com]
  P --> S[scorecard, reference agent claudecode]
  S --> D{any row with verdict Claude Code?}
  D -->|yes| H[read the failing cells, change one thing in Umbra, measure the subset again]
  H --> U
  D -->|no, on a full run| F[release, final run on the release, results page]
```

## Goals and Non-Goals

### The goal

One full run (61 tasks, both agents, 3 reps, `EVAL_UPSTREAM=anthropic`,
`--reference-agent claudecode`) of the released Umbra binary in which all of these hold:

| # | Row | task-3017, Umbra against Claude Code | Required |
|---|---|---|---|
| G1 | Time to first content | 3,036 ms against 994 ms | Umbra at or below Claude Code plus its noise band |
| G2 | Replies stopped at `max_tokens` | 10 against 0 | 0 |
| G3 | Runs that hit the step or time limit | 1 against 0 | 0 |
| G4 | Runs with a nonzero exit | 1 against 0 | 0 |
| G5 | Session pass rate | 90.5% against 95.2% | at or above Claude Code |
| G6 | Cache hit rate | 93.6% against 94.3% | at or above Claude Code minus its noise band, and above 93.6% |
| G7 | Hard tier mean score | 99.0% against 99.0%, Claude Code ahead by 0.01 | at or above Claude Code minus its noise band |
| G8 | Every other row | Umbra or tie | no row has the verdict "Claude Code" |
| G9 | Rows Umbra won in task-3017 (pass rate, compaction pass rate, prompt tokens, output tokens, cost, wall seconds) | Umbra | still Umbra |

G3, G4 and G5 are counts over a few cells, so one unlucky cell decides them. Each of them also needs
a second measurement with more reps before the goal counts as met: 10 reps of the session category
and 10 reps of `long-150-steps` and `facts-report`, both agents, with Umbra at or above Claude Code
on pass rate and on limit hits.

### Non-goals

- Changing Claude Code, its settings in the eval, or the tasks and their scorers.
- Text in any Umbra prompt that names an eval task, a file of a task, or a fact of a task.
- Settings applied only by `evals/agents/umbra.mjs`. Every change is a default of the shipped
  binary, because the comparison is each agent as shipped.
- Live text in the terminal while a reply streams. Streaming here is for timing and for large
  replies. The screen can stay as it is.

## Problem statement

Each cause below was read from the recorded run in
`C:\jason\dev\umbra\_agent_output\retired-worktrees\task-3017\_agent_output\task-3017\eval-runs\haiku-umbra-vs-cc-1\cells\<task>\<agent>\<rep>\`.
That folder is deleted a day after task-3017 was retired, so the facts are copied here.

### Four statements on the task-3017 results page are wrong

| The page says | The recorded run shows |
|---|---|
| `long-150-steps` rep 1 "reached the 60 step limit" | The limit is 200 (`task.json`). The runner killed the cell at request 201 |
| `branch-earlier` rep 1: "after the branch, Umbra rewrote `start.txt` and `second.txt`" | The files were wrong before the branch. Phase 0 ran `printf 'started\nstop\n'`. The model read "containing the word started and stop" as two words to write. The request after the branch was correct and `prefix.txt` was right |
| `long-resume` rep 3 "lost the passphrase and marker facts" | Nothing was lost. The request after the resume held all 123 messages, the passphrase and the 30 markers. The model replied with a question ("Do you want the passphrase in the file now?") and the run ended with exit 0 and no `summary.json` |
| `facts-report` rep 1: "its report lost five early facts" | No report was written. The cell was killed at request 151 of 150 while the model was reading the 30 files a second time |

### Cause of each row

**G1, time to first content.** `src/services/providers/anthropic.rs` never sets `stream`
(`request_body`, lines 45 to 64) and sends with `post_json_interruptible`. All 4,201 Umbra requests
were `stream: false`, so the number is the time to the whole reply: median 1,452 ms, p90 5,263 ms.
Claude Code streams: median 952 ms, p90 1,363 ms. The OpenAI provider already streams through
`post_stream` and `StreamAssembler` (`openai.rs` lines 202 to 218 and 612 to 740) and records
`timing.first_token_ms`.

**G2, replies stopped at `max_tokens`.** The request asks for `config.max_tokens.unwrap_or(16000)`
(`anthropic.rs:48`). There is no table of the largest output for each model. The 10 cut replies are
`csv-report-eight-reqs` reps 1 to 3, `newline-safe-generator` reps 1 to 3, `paths-with-spaces` reps
1 to 3 and `stack-vm-spec` rep 1. Nine of the ten are the reply to Umbra's own finish check message
("Before you finish, write one command that runs the request's examples and inputs its rules decide
but its examples do not show..."). The model answered with one bash tool call longer than 16,000
tokens. Umbra dropped the cut reply, told the model to write a shorter one, and the second try was
1,400 to 11,600 tokens. Nine of the ten cells passed, so the cost is 16,000 wasted output tokens and
one extra request each. Claude Code's largest tool input in the whole run was about 5,000 tokens.
Its replies of 15,000 to 28,000 output tokens are thinking.

**G3 and G4, the step limit and the nonzero exit.** Two cells, both killed by the runner, which
makes Umbra exit 1:

- `long-150-steps` rep 1. The model put the `CHECK:` line in the middle of items 02 to 62 instead of
  at the end, found the mistake in its own audit, and repaired each file with three calls. It was
  killed at request 201 with 44 of 70 items right. The other reps took 160 and 169 requests. Claude
  Code took 132 to 144.
- `facts-report` rep 1. Umbra's first compaction pass replaces old command outputs with
  "[Output removed to save context after you read it: N characters...]"
  (`compaction_service.rs:186`). After that the model read files 01 to 30 again with `grep`. The
  summary pass then wrote the five facts down correctly but called them "unverified", and the model
  read the files again. The other reps took 65 and 66 requests.

The runner counts every request that offers tools. Umbra's summary request offers the run's tools
(`compaction_service.rs:326`) and Umbra's own `--step-limit` does not count it
(`agent_service.rs:818`), so the runner's limit arrives 2 to 5 requests before Umbra's. That is not
the cause of either failure.

**G5, the session tasks.** Two cells, neither one a fault in resume or branch:

- `branch-earlier` rep 1: the misreading in phase 0 described above. Claude Code, which asks Haiku
  to think, wrote the files correctly in all three reps.
- `long-resume` rep 3: the model asked a question in a run that has nobody to answer it. Umbra's
  system prompt says "An unclear request: ask one short question instead of guessing". The eval
  starts Umbra with `-t <prompt>` and no terminal.

**G6, cache hit rate.** Umbra's 7.64 million uncached prompt tokens over 3 reps divide like this:

| Where | Requests | Uncached tokens | Share |
|---|---|---|---|
| New tool result and reply on an ordinary request | 3,932 | 5,563,498 | 72.8% |
| First request after old outputs were replaced by placeholders | 37 | 1,331,860 | 17.4% |
| First request of each cell | 183 | 488,101 | 6.4% |
| Summary requests and the request after a summary | 18 | 165,471 | 2.2% |
| First request of a resume, fork or branch | 27 | 94,684 | 1.2% |

No ordinary request missed the cache: the cache read equals the previous prompt within 5 tokens on
all 3,932. The misses that can be removed are these:

- The request body has one `cache_control` field at the top level and none on a block
  (`anthropic.rs:51`). So the cache is written only at the end of each request. After the
  placeholder pass rewrites old messages, nothing earlier in the prompt was ever written to the
  cache as its own entry, and the cache read is 0 on a prompt of 36,000 tokens on average.
- The first request of every cell reads 0 from the cache. The system prompt ends with the working
  directory, which is different in every cell, and the request is 2,667 tokens.
- The 3 summary requests were not cached (35,000 uncached tokens each), because the placeholder
  pass ran in the same step and changed the prefix first.

Closing all three would give 95.35%. Claude Code measured 94.3%.

**G7, hard tier mean score.** The two agents differ by 0.01 points. Umbra's lost points:

- `newline-safe-generator` rep 1 (0.85): the model's own finish check test failed on a quoted field.
  The model called the failure a mistake in its test and ran only the cases it had changed.
- `crlf-python-multi-edit` (0.91 in all reps, both agents): the new tests the request asks for are
  left out.
- `refactor-keep-40-tests` 1 of 3: the entry file is longer than the 60 lines the request allows.

All three are a requirement of the request that the final state does not meet and the finish check
did not catch.

**One more failure outside the listed rows.** `orders-16k-audit` rep 2: the model ran `cd orders`,
Umbra's shell kept that directory, and `summary.json` was written to `orders/summary.json`. The tool
result showed `"cwd": "orders"` and the model did not react. Claude Code made the same mistake once
in `cut-resume`.

### What Claude Code does that Umbra cannot do today

Claude Code asks Haiku for adaptive thinking at effort medium. Umbra's Anthropic provider has no
`thinking` setting (`anthropic.rs` builds no such field; `providers.*.thinking` applies only to the
OpenAI kind). `providers.*.effort` exists and is unset by default. Two of the failures above
(`branch-earlier`, the `CHECK:` line placement) are reading mistakes of the kind thinking reduces.
Whether thinking pays for itself is unknown and is one of the experiments below.

## Architectural Overview

```mermaid
flowchart TB
  subgraph services
    AG[agent_service.rs: step loop, finish check, limits]
    CS[compaction_service.rs: placeholder pass, summary pass]
    subgraph providers
      AN[anthropic.rs]
      OA[openai.rs: StreamAssembler]
    end
  end
  subgraph utils
    HT[http.rs: post_stream, StreamEvent]
    TK[tokens.rs: WINDOW_TABLE]
  end
  subgraph models
    MC[model_catalog.rs: KNOWN_MODELS]
    CF[config.rs: ProviderConfig]
  end
  subgraph templates
    SY[system.jinja]
    FC[finish check template]
    CP[compact_summary.jinja, compact_resume.jinja, placeholder text]
  end
  AG --> AN
  AG --> CS
  AN -->|W1 stream, W3 cache breakpoints, W6 thinking| HT
  AN -->|W2 largest output for the model| MC
  AG -->|W4 no terminal wording| SY
  AG -->|W2, W7 wording| FC
  CS -->|W5 wording, W3 order of passes| CP
```

## Detailed Technical Sections

### Components and Interfaces

The work items are ordered by how certain the cause is. W1 to W4 fix a cause that is known. W5 to W8
are experiments: each is one change, measured on its own against the same subset before it is kept.

**W1. The Anthropic provider streams (G1, and needed by W2).**

- `request_body` sets `"stream": true` unless `providers.*.stream` is false, the same setting the
  OpenAI provider reads.
- `send` uses `post_stream` and `StreamEvent`, so Ctrl+C works as it does for the OpenAI provider.
- A new assembler for the Messages stream reads `message_start` (input usage),
  `content_block_start`, `content_block_delta` (`text_delta`, `input_json_delta`, `thinking_delta`,
  `signature_delta`), `content_block_stop`, `message_delta` (`stop_reason`, output usage) and
  `error`. It rebuilds the same JSON document the API returns without streaming, including thinking
  blocks with their signatures, and passes it to the existing `parse_response`. Nothing after
  `parse_response` changes.
- `timing.first_token_ms` is set at the first `content_block_delta`.
- An `error` event in the middle of a stream and a stream that ends without `message_stop` return a
  `ProviderError` that the existing retry handles. A partial reply is never used.
- Before writing the assembler, read how `evals/src/services/proxy.mjs` decides "first content" for
  a stream, so the row measures the same event for both agents.

**W2. No reply is cut at `max_tokens` (G2).** Two changes, measured separately:

- `KNOWN_MODELS` in `src/models/model_catalog.rs` gets a column for the largest output of each
  model, and `anthropic.rs` asks for that number when `providers.*.max_tokens` is unset. Read the
  current limits for each Claude model from the Anthropic documentation (the `claude-api` skill has
  them); do not take them from memory. An unknown model keeps 16,000. A large `max_tokens` needs a
  streamed request, which is why W1 comes first.
- The finish check message asks for one command, and Haiku answers with a test program of more than
  16,000 tokens. Change the wording so the check is small: for example a limit on its length, or a
  test file written first and run by a second short command. Keep the wording that works on the
  first try in the four tasks above with the fewest output tokens.

The count of cut replies must reach 0 without the output tokens per rep going up.

**W3. Cache breakpoints (G6).**

- Send `cache_control` on blocks instead of the one top level field: one on the last block of the
  part of the prompt that is the same for every session (tools, then the system text that does not
  change), one on the first user message, and one on the newest message. Move the working directory
  and the other lines that differ between sessions into a system block after the first breakpoint.
- Check the smallest prefix the API will cache for `claude-haiku-5-5` in the documentation. Umbra's
  whole first request is 2,667 tokens. If that is under the minimum, the first request of a cell
  cannot be cached and that 6.4% stays.
- In `compact_if_needed`, when both passes will run in one step, send the summary request before the
  placeholder pass rewrites the history, so the summary request reads the cache.
- The placeholder pass costs one full miss each time it runs (37 times, 36,000 tokens each). Measure
  one arm that makes the pass run less often by removing more each time (a lower
  `target_ratio`), on the compaction category with 5 reps. Keep it only if the compaction pass rate
  does not fall.

**W4. A run with no terminal does not ask questions (G5).** `system.jinja` tells the model to ask
one short question when a request is unclear. When Umbra is started with a prompt and no terminal,
render that line as: nobody can answer a question in this run, so choose the most reasonable
reading, say which reading was chosen in the final reply, and do the work. The existing interactive
wording stays for a terminal session. Find how `run_service.rs` already tells the two cases apart
(the step limit code does: it exits without a terminal and asks with one).

**W5. Placeholder and summary wording (G3, G4).** The `facts-report` loop came from two texts:

- The placeholder says the output was removed. Add that the model already read it and that what it
  learned from it still holds, so reading it again is only needed for a detail it did not write down.
- `compact_summary.jinja` heading 4 gets one sentence: facts taken from command output are recorded
  as facts, with their exact values, and are not marked as unverified.

Measure on `facts-report`, `long-150-steps`, `glossary-codes` and `records-threshold`, 10 reps, by
requests per cell and pass rate.

**W6. Thinking on the Anthropic provider (G5, G7, G3).**

- First record what Claude Code sends: run one Claude Code cell with the proxy writing the request
  body to disk, and read the `thinking` and `output_config` fields.
- Add `providers.*.thinking` support to `anthropic.rs` for the values the documentation gives for
  current Claude models, and replay thinking blocks unchanged in later requests (the raw blocks are
  already kept under `RAW_CONTENT_KEY`).
- Measure three arms on the hard, session and compaction categories, 3 reps: off (today), adaptive
  at effort low, adaptive at effort medium. Thinking raises output tokens, time and cost, which are
  rows Umbra wins. The default changes only if an arm improves G5 or G7 and every G9 row keeps its
  verdict. If no arm does, the setting ships and stays off by default.

**W7. The finish check finds requirements that were skipped (G7).** One arm: the finish check also
asks the model to list each numbered requirement of the request and name the file or command output
that shows it is met, and says that when a check fails the code is wrong until the request text
proves the check wrong. Measure on the hard tier, 3 reps, by mean score and output tokens.

**W8. The working directory after `cd` (the `orders-16k-audit` failure).** One arm: when a command
leaves the shell in a different directory than before, the tool result says so in a sentence of its
own, with the full path, in addition to the `cwd` field. Measure on the compaction and session
categories.

**W9. Measurement fixes in `evals/`.**

- The row "Cache hit rate, 5 requests after a compaction" finds a compaction by a changed earlier
  message, which counts 2,083 events for Claude Code that are not compactions. Use each agent's own
  compaction count to place the events, so the row can be compared and counts for G8.
- Correct the four statements on `evals/results/umbra-vs-claude-code-haiku-5-5.md` listed above.
- Add `--reps` runs of a task subset to the README if the command line does not already allow them.

### The hill climb loop

Use the `hillclimb` skill. For each work item:

1. Build the binary in the ticket's worktree and point the eval at it with `UMBRA_BIN`.
2. Run the subset named for that item, both agents only when Claude Code's number for that subset is
   older than the current Claude Code version; otherwise Umbra alone against the stored Claude Code
   cells.
3. Read the failing cells, not only the scorecard. Write down what each failure says about the cause
   before the next change. The four wrong statements above came from reading scores without the
   trajectories.
4. Keep the change if its row improves and no G9 row changes verdict. Otherwise revert it and record
   the numbers.

After W1 to W9, run the full suite. If any goal row fails, go back to step 3 for that row. The goal
is the only end. When three changes in a row for one row have not moved it, or the plan is finished
and a row is still unmet, ask Fable with the `fable-advice` skill: list everything tried with its
numbers and what is still wrong, and work the directions that come back.

### Data Flows and Security

```mermaid
sequenceDiagram
  participant AG as agent_service
  participant AN as anthropic.rs
  participant API as api.anthropic.com
  AG->>AN: complete(messages, tools)
  AN->>API: POST /v1/messages, stream true, block level cache_control
  API-->>AN: message_start (input usage)
  API-->>AN: content_block_delta (first one sets first_token_ms)
  alt stream completes
    API-->>AN: message_delta (stop_reason, output usage), message_stop
    AN-->>AG: ModelResponse rebuilt from the blocks
  else error event, or the stream ends early
    AN-->>AG: ProviderError, the partial reply is dropped, existing retry
  else Ctrl+C
    AN-->>AG: interrupted, as the OpenAI provider does
  end
```

Risks:

- **A partial tool call is run.** The assembler returns a reply only after `message_stop`. A reply
  with `stop_reason` `max_tokens` keeps going through the existing path that drops it.
- **Thinking blocks changed on replay.** The API rejects a history whose thinking block or signature
  was altered. The assembler stores each block exactly as received, and the placeholder and summary
  passes must not edit an assistant message that holds one. Add a test.
- **The login.** The eval uses the Claude Code subscription login and reads the access token before
  each phase. Nothing in this work refreshes the login or gives an agent the refresh token. If the
  account's usage limit is reached, wait for the reset and continue.
- **Prompt changes reach every model.** `system.jinja`, the finish check, the placeholder and the
  summary prompt are also used with the local Qwen model, which is Umbra's main target. Before the
  release, run the local suite for Umbra alone when the llama server is free and compare with the
  last recorded Umbra numbers. If a wording change lowers them, limit that wording to the Anthropic
  provider.
- **Other agents on the machine.** The Anthropic run needs no GPU and has its own lock file. It
  waits for free memory while other tickets build Rust, which task-3017 measured at about 10 minutes
  of a 95 minute run.

## Alternatives Considered

| Option | For | Against | Decision |
|---|---|---|---|
| Raise `max_tokens` only, leave the finish check wording | One line | The model then writes test commands of 20,000 tokens or more and Umbra loses output tokens, a row it wins | Do both parts of W2 and measure each |
| Lower `max_tokens` stops by reusing the cut reply | No tokens wasted | A cut tool call has no usable arguments (`{}` in the saved replies) | Rejected |
| Turn the placeholder pass off and use the summary pass alone | Removes 17.4% of the uncached tokens | The placeholder pass keeps the whole history, and Umbra's compaction pass rate (88.9% against 51.9%) is its largest win | Rejected; W3 tunes how often it runs |
| Turn thinking on by default to match Claude Code | Likely fixes reading mistakes | Costs output tokens, time and money on every request | An experiment (W6), default changes only on evidence |
| Set better values in `evals/agents/umbra.mjs` | Fast | Measures a configuration no user has | Rejected |
| Count the summary request in Umbra's own `--step-limit` | Umbra's limit and the runner's agree | Changes what a user's `--step-limit` means for 2 to 5 requests, and did not cause either failure | Not planned |
| Accept the single cell differences as noise | No work | The ticket's goal is to tie or beat on those rows, and three of the cells have a cause in Umbra's own prompts | Rejected |

## Testing strategy

Integration tests in `tests/` run the real binary against the scripted model. Add:

- A scripted Anthropic server that streams: text only, one tool call split over several
  `input_json_delta` events, two tool calls in one reply, a thinking block with a signature followed
  by a tool call, `stop_reason` `max_tokens` in the middle of a tool call, an `error` event in the
  middle of a stream, and a connection closed before `message_stop`. Each case checks the actions
  Umbra takes and the next request body.
- The second request of a session replays the thinking block byte for byte.
- `providers.*.stream = false` sends a request without `stream` and still works.
- `max_tokens` in the request equals the catalog value for a known Claude model, 16,000 for an
  unknown one, and the configured value when set.
- The request has `cache_control` on the expected blocks, and the bytes before the first breakpoint
  are equal for two sessions started in different folders.
- When both compaction passes run in one step, the summary request body starts with the same
  messages as the request before it.
- The system prompt of a run with no terminal has the wording of W4, and a run with a terminal has
  the existing wording.
- `cargo test --test documentation` passes after the documentation changes.

Eval measurements, all on `claude-haiku-5-5`:

| When | What runs |
|---|---|
| After each work item | The subset named in that item |
| After W1 to W9 | Full run, 3 reps, both agents |
| Before the goal counts | Session category at 10 reps, `long-150-steps` and `facts-report` at 10 reps, both agents |
| After the release | Full run of the released binary; this run's scorecard is the one the goal is judged on |

Deliverables of the implementation ticket: the code and tests, the documentation for each changed
setting and message (`docs/`, and umbra.ing when a setting or default changes), a release, a new
results page under `evals/results/` with the before and after of every goal row, and the corrected
task-3017 page.
