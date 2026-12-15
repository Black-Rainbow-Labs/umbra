# Long sessions and compaction

This page explains what Umbra does when a session grows close to the model's context window: when
compaction runs, what it removes, which settings change it, and how to run it yourself. Compaction
is on by default, so a long session keeps going without any setting.

## Terms used on this page

| Term | Meaning |
|---|---|
| Context window | The most tokens the model can read in one request. A token is about four characters of English. The request holds the system prompt, the tool definitions and every message of the session |
| Compaction | Making the history smaller before a request, so the request fits in the context window |
| Mask pass | The first step. It replaces old command outputs with a short placeholder |
| Summary pass | The second step. It asks the model to write a summary of the middle of the session and replaces that part with the summary |
| Trigger | The size at which compaction starts: `compaction.trigger_ratio` of the context window |

The [glossary](glossary.md) explains every other term.

## A first example

A model with a context window of 9,000 tokens is asked to print a number list eight times. Each
output is about 3,000 characters. Umbra 1.3.0 printed this while it ran, with a scripted model:

```text
  $ seq 1 804
  ↻ compacted: cleared 3 old command outputs · 7.3k → 4.4k tokens of 9k
  $ seq 1 805
```

The request was 7.3k tokens, which is above the trigger of 7.2k (80% of 9,000). Umbra replaced three
old outputs and the request fell to 4.4k tokens. The model was then asked for its next step. What the
model saw for the oldest output before and after the pass:

| | The message the model reads |
|---|---|
| Before | The result of `seq 1 800`: a JSON object with `"returncode": 0` and an `output` of 3,092 characters |
| After | `[Output removed to save context after you read it: 3092 characters, return code 0. Run the command again if you need it.]` |

The command the model ran and its own reasoning stay in the history. The full output stays in the
session's trajectory file, so you can still read it.

## When compaction runs

Before each request, Umbra estimates how large the request will be.

1. If the provider reported the size of the last request, the estimate is that size plus an
   estimate for the messages added since.
2. When there is no reported size, as right after a compaction, the estimate is the whole history
   plus the tool definitions.
3. An estimate counts four bytes of text as one token and adds 4 tokens for each message. An image
   counts one token for each patch of 28 by 28 pixels.

When the estimate reaches `compaction.trigger_ratio` of the context window, 0.8 by default,
compaction runs before the request is sent. The status bar shows the same estimate. See
[the status bar](#what-the-status-bar-shows).

A provider can also refuse a request as too long, which happens when the estimate was too low. Umbra
reads these phrases in an HTTP 400 or 413 answer as a refusal for length: "prompt is too long",
"context length", "context_length_exceeded", "maximum context", "exceeds the available context
size", "too many tokens" and "context window". Umbra then runs one summary pass and sends the request
once more. A local server that words the refusal differently is not recognized, and the call fails.

### The context window Umbra uses

Umbra takes the context window from the first of these that gives a number.

| Order | Source | Applies to |
|---|---|---|
| 1 | `compaction.context_window`, or `--context-window <tokens>` for one run | Every provider |
| 2 | The provider's own `context_window` setting | Providers of the `openai` kind |
| 3 | A table of known models | Both kinds |
| 4 | `/props` on a server on this machine, which llama.cpp and NInfer answer with `n_ctx` | Providers of the `openai` kind |
| 5 | `/models` on the server, which vLLM, llama.cpp and OpenRouter answer with a size for each model | Providers of the `openai` kind |
| 6 | 128,000 | Every provider |

The `anthropic` kind uses the table only. In the table, a model name that starts with `claude-` has
200,000 tokens, `gpt-5` has 400,000, `gpt-4.1` has 1,047,576, `gpt-4o` has 128,000, and `o3` and `o4`
have 200,000. A model id that ends in `[1m]` has 1,000,000. The table matches the part of the id
after the last `/`.

`compaction.max_context_tokens` caps the result. With a cap of 100,000, Umbra compacts as if the
window were 100,000 tokens at most, so a session on a model with a very large window stays fast.
0 means no cap.

## The two passes

```mermaid
flowchart LR
    A["Estimate reaches<br/>the trigger"] --> B["Mask pass:<br/>old outputs become placeholders"]
    B --> C{"Still above<br/>the target?"}
    C -- no --> D["Send the request"]
    C -- yes --> E["Summary pass:<br/>the model summarizes the middle"]
    E --> D
```

The target is `compaction.target_ratio` of the window, 0.6 by default.

### The mask pass

The mask pass costs no model call. It replaces the content of old command outputs with the
placeholder shown above, which gives the size and the return code. A mask pass keeps these outputs
as they are:

- The outputs after the last reply of the model, because the model has not read them yet.
- The newest outputs the model has read, worth `compaction.protect_recent_ratio` of the window, and
  never more than `compaction.protect_recent_max` tokens.
- Outputs shorter than `compaction.mask_min_chars`, 400 characters by default.
- Outputs that were read from a `SKILL.md` file, because the model needs a skill for the whole task.
- The results of `task` calls, because each one is a [sub agent's](sub-agents.md) report and the only record of its work.
- Outputs that are already masked.
- The first part of the history, when `compaction.keep_first_ratio` is above 0. See
  [the kept first part](#the-kept-first-part).

A mask pass that would free less than `compaction.min_reclaim_ratio` of the window, and at most
`compaction.min_reclaim_max` tokens, does nothing. Changing an earlier message makes the provider's
prompt cache miss from that message on, so a pass that frees little costs more than it saves.

### The summary pass

The summary pass asks the model to write a summary, and it runs when the mask pass leaves the
estimate above the target. Umbra sends the history and a request to summarize, with the same tools,
so the request reads the provider's prompt cache. The model writes the summary under seven fixed
headings: the task, the work done, the files, the commands and findings, the errors and fixes, the
current state and the next step.

The new history is these parts, in order:

1. The system prompt and your first message, and the kept first part when there is one.
2. Every follow up task you typed. A summary never replaces one.
3. The summary, as a user message that says the session was compacted.
4. The newest turns, worth `compaction.keep_recent_ratio` of the window. They always start at a
   reply of the model, so every tool result still follows its tool call.

The run with a 10,700 token window and a scripted model printed:

```text
  ↻ compacted: summarized 12 messages · 9.3k → 4.1k tokens of 10.7k
```

The history before the summary was the system prompt, your message and seven pairs of a reply and a
result. The history after was the system prompt, your message, the summary, and the newest reply
with its result. The cost of the summary call is added to the cost of the run. The summary call does
not count as a step for `step_limit`.

The summary pass also has these rules:

- A request to summarize that is itself too long drops the oldest half of the part to summarize and
  is sent again.
- A summary pass that fails leaves the history as it was and prints the reason. Umbra does not try
  another summary until the estimate is 10% larger than at the failure.
- A summary only replaces conversation. The system prompt, the instruction files and the tool
  definitions stay. When the part to summarize holds fewer tokens than a mask pass must free
  (`compaction.min_reclaim_ratio` of the window, at most `compaction.min_reclaim_max`), Umbra makes
  no summary and prints one warning with the size of the fixed part.
  Starting fewer MCP servers, with `--mcp` or `mcp.disabled`, or deferring their tools reduces the
  fixed part. See [MCP](mcp.md).
- A summary replaces the session summary shown in `umbra sessions`.

### The order with the anthropic provider

With the anthropic provider, when the mask pass would not bring the estimate below the target, the
summary pass runs first, on the history as the last request sent it. The summary request then reads
the prompt cache. Masking first would change earlier messages and make that request miss the cache.
The mask pass runs afterward only when the summary did not compact.

### The kept first part

`compaction.keep_first_ratio` keeps the first part of the history word for word through every mask
pass and every summary, up to `compaction.keep_first_max` tokens. The request after a compaction can
then read that part from the prompt cache. Unset, it is 0.28 for the anthropic provider and 0 for
every other provider. Unset, `compaction.protect_recent_ratio` is 0.1 for the anthropic provider and
0.2 for every other provider.

## The settings

Every setting is in the `[compaction]` table of `~/.umbra/config.toml`. `umbra config set
compaction.trigger_ratio 0.7` changes one. Ratios are shares of the context window.

| Setting | Default | Meaning |
|---|---|---|
| `compaction.enabled` | `true` | Compact the history when the request nears the context window. `--no-compact` turns it off for one run |
| `compaction.context_window` | `0` | The window in tokens. 0 asks the provider, then the table, then uses 128,000. `--context-window <tokens>` sets it for one run |
| `compaction.max_context_tokens` | `0` | Compact as if the window were at most this many tokens. 0 means no cap |
| `compaction.trigger_ratio` | `0.8` | Compact when the request estimate reaches this share of the window |
| `compaction.target_ratio` | `0.6` | A mask pass that leaves the estimate above this share is followed by a summary pass. It is never above `compaction.trigger_ratio` |
| `compaction.protect_recent_ratio` | unset | The newest outputs worth this share are never masked. Unset is 0.1 for the anthropic provider and 0.2 for the others |
| `compaction.protect_recent_max` | `40000` | The protected outputs are never more than this many tokens |
| `compaction.min_reclaim_ratio` | `0.1` | A mask pass must free this share of the window, or it masks nothing |
| `compaction.min_reclaim_max` | `20000` | The share to free is never more than this many tokens |
| `compaction.keep_recent_ratio` | `0.1` | The newest turns worth this share are kept word for word after a summary |
| `compaction.keep_first_ratio` | unset | The first part worth this share is never masked or summarized. 0 is off. Unset is 0.28 for the anthropic provider and 0 for the others |
| `compaction.keep_first_max` | `60000` | The kept first part is never more than this many tokens |
| `compaction.mask_min_chars` | `400` | Outputs shorter than this many characters are never masked |

For two window sizes with the defaults of the anthropic provider, the token counts are these:

| | Window of 200,000 tokens | Window of 32,000 tokens |
|---|---|---|
| Trigger | 160,000 | 25,600 |
| Target | 120,000 | 19,200 |
| Protected newest outputs | 20,000 | 3,200 |
| Least a mask pass must free | 20,000 | 3,200 |
| Newest turns kept after a summary | 20,000 | 3,200 |
| Kept first part | 56,000 | 8,960 |

[Configuration](configuration.md) lists every other setting. The `[compaction]` settings are also
in the `/config` modal, in the Compaction section.

## Compacting by hand

| To | Do this |
|---|---|
| Summarize the history now | Type `/compact` at the prompt where you type your next message, or at the comment prompt after Ctrl+C |
| Tell the summary what to keep | Type `/compact keep the failing test names`. The text becomes a line in the summary request |
| Compact a session another program is running | `umbra session compact` or `umbra session compact "<focus>"`. The summary happens before the next model call |
| Turn compaction off for one run | `umbra --no-compact "<task>"` |
| Turn compaction off for every run | `umbra config set compaction.enabled false` |

`/compact` runs the summary pass. When there is nothing between your first message and the newest
turns to summarize, Umbra prints `nothing to compact yet: the history is only the system prompt, the
task and the newest turns`.

With compaction off, a request that is longer than the window is refused by the provider and the
call fails.

## What the status bar shows

The context bar of [the status bar](terminal.md) shows the estimate that compaction uses, as a
share of the window and in tokens, such as `33% · 42.6k / 128k`. The mark `┊` shows where the trigger
is. The label reads `compacting` while a pass runs. Each compaction adds a line that starts with `↻`
to the transcript, as in the examples above. The status bar has no count of compactions.

When the estimate is past the trigger and compaction cannot help, Umbra prints a warning once. One
warning says that the history is only the system prompt, the task and the newest turns. The other
gives the share of the window the system prompt, the instruction files and the tool definitions
take. `--verbose` prints the warning every time.

## What is recorded

The trajectory file written by `-o` or `umbra export` has an `info.compactions` list with one entry
for each compaction: the `kind` (`mask` or `summary`), the `reason` (`threshold`, `overflow` or
`manual`), the estimate before and after, the window, the positions of the masked messages, and for
a summary the messages it replaced and its text. `info.model_stats.compactions` is the count. A
masked output keeps its full text in `extra.raw_output`. Text that a summary replaced stays in the
session journal, and when [memory](memory.md) is on, later sessions can find it there.

## Hooks

[Hooks](hooks.md) see compaction at two events. `pre_compact` runs before a pass and `post_compact`
runs after it. Both receive a `trigger` field with the value `auto` for a pass that started at the
trigger, `overflow` for the pass after a refusal for length, or `manual` for `/compact` and
`umbra session compact`.

- A `pre_compact` hook can add focus text for the summary. The text joins the focus you typed.
- A `pre_compact` hook can block a manual compaction. A pass that started on its own is not blocked.
- A `post_compact` hook can add text to the newest message.

## Where to go next

- [How it works](how-it-works.md): the loop, and what the model receives.
- [Configuration](configuration.md): every setting.
- [Architecture](architecture.md): the code for each pass.
- [Models and credentials](providers.md): the prompt cache and the context window of each provider.
