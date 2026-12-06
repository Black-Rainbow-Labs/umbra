# Cost and usage

This page explains how Umbra works out what a task costs, how to see the cost, how to set a price
for a model Umbra has no price for, how to stop a run at a cost, and what the weekly usage bar
shows. It ends with a worked example that computes the cost of one task from its token counts.

## See the cost of a run

The status bar shows the cost of the session so far, as `$0.03`. It shows two decimals and leaves the
cost out when it is 0, as it is for a local model. `--verbose` prints the total after each model
call, with more decimals. This run made three model calls with Claude Sonnet 5.5:

```text
$ umbra -y -m gateway/claude-sonnet-5-5 --verbose "run two commands"
❯ run two commands

  step 1 · $0.0216
  $ echo step 0
  ⎿  step 0

  step 2 · $0.0268
  $ echo step 1
  ⎿  step 1

  step 3 · $0.0345
● Done.
  · exit status Replied · 3 model calls · tokens in/out 23450/700 · 0 compactions
```

Each `step` line shows the total so far, not the cost of that step. The trajectory file keeps the
numbers. `model_stats` in the file holds the totals for the run:

```json
{"instance_cost":0.03448,"api_calls":3,"input_tokens":23450,"output_tokens":700,"compactions":0,"cache_read_tokens":12900,"reasoning_tokens":0}
```

Each assistant message in the file also has its own `cost` and `usage` in `extra`, so the cost of
one call can be read from the file.

## How the cost is worked out

Umbra reads four token counts from each reply and multiplies each by a price in dollars per million
tokens:

| Token count | What it is | Priced at |
|---|---|---|
| Input tokens | The part of the prompt that was not read from the cache | The input price |
| Cache write tokens | The part of the prompt that was written to the cache. Only Anthropic reports them | The cache write price |
| Cache read tokens | The part of the prompt that was read from the cache | The cache read price |
| Output tokens | The tokens the model wrote, including the reasoning tokens of a model that thinks | The output price |

The cost of one call is the sum of the four products. The total in the status bar adds the cost of every
model call of the loop, every compaction summary and the request for the session title.

For a provider of the `openai` kind, the prompt tokens that the server reports as `cached_tokens`
are counted as cache read tokens, and the rest of the prompt as input tokens. A server of that kind
reports no cache write tokens. `model_stats.input_tokens` is the sum of input, cache read and cache
write tokens, so it is larger than the number of tokens priced at the input price. The prompt
cache is described in [Models and credentials](providers.md#the-prompt-cache).

## The price table

Umbra has prices for these Claude models, in dollars per million tokens. The first row whose model
name matches the start of the model id is used. The prices come from Anthropic's published first
party rates, checked on 2026-11-08.

| Model id starts with | Input | Output | Cache read | Cache write |
|---|---|---|---|---|
| `claude-fable-5-1` | 10.00 | 50.00 | 0.25 | 12.50 |
| `claude-mythos-5-1` | 10.00 | 50.00 | 0.25 | 12.50 |
| `claude-fable-5`, which covers `claude-fable-5-2` | 10.00 | 50.00 | 1.00 | 12.50 |
| `claude-opus-5-5` | 4.00 | 20.00 | 0.20 | 5.00 |
| `claude-opus-5` | 5.00 | 25.00 | 0.50 | 6.25 |
| `claude-opus-4` | 5.00 | 25.00 | 0.50 | 6.25 |
| `claude-sonnet-5`, which covers `claude-sonnet-5-5` | 2.00 | 10.00 | 0.20 | 2.50 |
| `claude-sonnet-4` | 3.00 | 15.00 | 0.30 | 3.75 |
| `claude-haiku-5-5` | 0.10 | 0.50 | 0.01 | 0.125 |
| `claude-haiku-4-5` | 1.00 | 5.00 | 0.10 | 1.25 |

A model that matches no row costs 0. That is right for a model on your machine. It also means that
every OpenAI model, every Claude 3 model and every model reached through OpenRouter shows a cost of
0 until you set a price. `umbra models` lists models by name and does not show prices.

## Set a price

Set both `input_cost_per_mtok` and `output_cost_per_mtok` on a provider to price any model it
serves:

```toml
[providers.openai]
input_cost_per_mtok = 1.25
output_cost_per_mtok = 10.00
```

```bash
umbra config set providers.openai.input_cost_per_mtok 1.25
umbra config set providers.openai.output_cost_per_mtok 10.00
```

- Both settings must be set. A provider with only one of them uses the price table.
- Both settings apply to every model of the provider, including a model that is in the price table.
  They replace the table price.
- The cache prices follow from the two settings. Cache read tokens cost 10% of the input price, and
  cache write tokens cost 125% of the input price.
- The values are dollars per million tokens.

## What the status bar shows

The cost is one part of the status bar, between the agent time and the model name. It is the total
for the session, and a resumed session starts again from the cost the session had when it was saved.
When the terminal is too narrow for the whole bar, Umbra leaves out the cost before the model name.
See [The terminal view](terminal.md) for the whole bar.

## Stop a run at a cost

`cost_limit` stops a run after a number of dollars. The default is 0, which means no limit. Set it
in the config file, with `--cost-limit` or `-l`, or with `umbra config set cost_limit 0.50`.

```text
$ umbra -y -m gateway/claude-sonnet-5-5 --verbose --cost-limit 0.02 "run two commands"
❯ run two commands

  step 1 · $0.0216
  $ echo step 0
  ⎿  step 0

✖ Stopped: the step or cost limit was reached
  · exit status LimitsExceeded · 1 model calls · tokens in/out 8400/180 · 0 compactions
```

- Umbra checks the limit before each model call. The call that carries the total past the limit
  has already happened, so the total can end above the limit, as it did here.
- The limit counts from the start of the run, and follow up tasks in the same run add to the total.
  A resumed session counts from where it was resumed. In an editor over ACP, each prompt counts on
  its own.
- When the run is in a terminal, Umbra asks what to do instead of stopping:
  `Limit reached (steps N, cost $X). New limits as steps,cost (0 means none), or Enter to stop:`.
  The numbers in the question are the limits now in force. Type two numbers separated by a comma, such
  as `0,1.00`, to carry on with new limits. Enter stops the run.
- When the run is not in a terminal, the run ends with the exit status `LimitsExceeded`, and the
  exit code is 1.
- `step_limit` stops a run after a number of model calls, in the same way.

See [Modes](modes.md) for the other limits.

## Weekly usage

When the session uses the Claude Code login, or `ANTHROPIC_AUTH_TOKEN`, the status bar shows how
much of your weekly Claude limit is used, as `week ███░░░ 23%`. The bar has six cells. It is green
below 70%, yellow below 90% and red from 90%. A session that uses an API key or a local server shows
no bar and makes no request for it. See [Models and credentials](providers.md#claude) for how Umbra
finds the login.

Umbra gets the number in two ways:

- It asks `https://api.anthropic.com/api/oauth/usage` with the login's token. A poll starts when the
  session begins and after a turn ends, and two polls are never closer than 180 seconds. Umbra shows
  the `seven_day` value.
- Each reply from the API carries the same numbers in its rate limit headers, and Umbra updates the
  bar from them between polls.

Click the bar, or press Tab to reach it and then Enter, to open a line above the status bar:

```text
weekly usage 23% · resets in 3d 4h · 5 hour window 12% · not updated recently
```

The line shows the share of the week used and the time until it resets. The 5 hour window appears
when the endpoint reports it. `not updated recently` appears when the last poll failed.

What Umbra does when a poll fails:

| Answer | What the bar does | When Umbra asks again |
|---|---|---|
| HTTP 429 | Keeps the last value and draws it dim | After 2, then 5, 10, 20 and 30 minutes for each 429 in a row |
| HTTP 401 | Hides the bar | After 5 minutes |
| A network error, or HTTP 5xx | Keeps the last value and draws it dim | After 60 seconds |
| Any other answer, or an answer Umbra cannot read | Hides the bar for the rest of the session | Never |

The token is sent only to `api.anthropic.com`. A `base_url` in a config file never changes where it
goes. `usage.enabled = false` turns the polling and the bar off.

## A worked example

This example computes the cost of the three call run at the top of this page from its token counts.
The model is Claude Sonnet 5.5, so the prices are $2.00 for input, $2.50 for cache write, $0.20 for
cache read and $10.00 for output, each per million tokens. The token counts are the ones the three
replies reported. In these runs the provider `gateway` was a test server that reports these fixed
token counts. Each product is the token count divided by 1,000,000 and multiplied by the price.

| Call | Input | Cache write | Cache read | Output |
|---|---|---|---|---|
| 1 | 2,400 tokens, $0.0048 | 6,000 tokens, $0.0150 | 0 tokens, $0 | 180 tokens, $0.0018 |
| 2 | 300 tokens, $0.0006 | 900 tokens, $0.00225 | 6,000 tokens, $0.0012 | 120 tokens, $0.0012 |
| 3 | 250 tokens, $0.0005 | 700 tokens, $0.00175 | 6,900 tokens, $0.00138 | 400 tokens, $0.0040 |

The three calls cost these amounts:

| Call | Sum of the four products | Total so far |
|---|---|---|
| 1 | $0.0216 | $0.0216 |
| 2 | $0.00525 | $0.02685 |
| 3 | $0.00763 | $0.03448 |

The total of $0.03448 matches `instance_cost` in the trajectory. The status bar shows `$0.03`. The
`step 2` line in the output above reads `$0.0268` because it is the total of $0.02685 cut to four
decimals.

The cache made the task cheaper. The three calls sent 23,450 tokens of prompt in all (2,950 input
tokens, 7,600 cache write tokens and 12,900 cache read tokens). With no cache, every one of them
would be input at $2.00 per million, which is $0.0469, and the 700 output tokens cost $0.0070, for
$0.0539 in all. The run cost $0.0345, about 36% less.
