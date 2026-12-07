# Qwen4 Co-Pilot does not apply clothes and environment changes (task-3295)

The question from the ticket: the Co-Pilot runs on Qwen4, and when it is asked to change part of an image
prompt, such as the environment or the clothes a person wears, it fails to do so over and over. Is it the
LoRA, or something else?

**Answer: it is the qwen4 ui-agent v5 adapter.** The base Qwen4 model with no adapter applies the same
changes. So do the earlier Qwen4 adapter v1 and the previous daily driver, Qwen 3.8 with ui-agent-v9. v5
copies the prompt it wrote on the previous turn and changes one phrase in it, so the old clothes or the old
setting stay in the rest of the prompt and Krea 2 draws them. Sometimes it sends the previous prompt back
word for word.

The Co-Pilot code, the system prompts, the tools and the reasoning effort setting are not the cause. Every
model below was given the same requests.

## What the model is given

The production Co-Pilot (ai-service `chat.service.ts`, `AgentChatModal.tsx`) sends:

- the chat page system prompt, then the UI control system prompt (`getUiControlToolsSystemPrompt('normal', 'image-creator', ...)`),
- the full conversation history, including every earlier `aiGenerateImages` call and its tool result,
- `UI_CONTROL_TURN_REMINDER` just before the newest user message. Its first rule is "An adjustment to the
  picture means REWRITE THE WHOLE PROMPT and call aiGenerateImages",
- the 38 UI control tool definitions, temperature 0.2, and `reasoning_effort: low`.

`edit-test.cjs` builds exactly that request from the compiled backend (`backend/dist`), sends it to an
OpenAI compatible endpoint, plays back the tool result the production `aiGenerateImages` handler returns,
and lets the model write its "Done." reply, so each turn's history matches production. Turn 1 asks for an
image. Each later turn asks for one change. The grader checks the new `aiGenerateImages` prompt for the
requested change (words that must appear), for leftovers from before the change (words that must be gone),
and for a prompt sent back unchanged.

There are 7 conversations with 12 edits in all. Each set was run 3 times, so a row below is 36 edits.

| conversation | first request | edit |
|---|---|---|
| env-beach-to-cabin | woman in a red bikini doing yoga on a beach at sunset | change the environment to a snowy mountain cabin at night |
| clothes-bikini-to-leather | same | change her clothes to a black leather jacket and blue jeans |
| clothes-suit-to-hawaiian | man in a navy business suit reading a newspaper in a coffee shop | put him in a hawaiian shirt and shorts instead |
| env-field-to-tokyo | woman in a white sundress walking through a wheat field | move her to a busy Tokyo street at night with neon signs |
| chain-env-then-clothes | woman in a red bikini on a beach | change the setting to a modern loft apartment, then put her in a green silk evening gown |
| clothes-short-phrasing | woman in a yellow raincoat on a rainy city street | different outfit, make it a red cocktail dress |
| long-chain | woman in a cream knit sweater on a pickup truck in a desert | rooftop bar in Manhattan, white tennis dress, rainy pine forest, black wetsuit, snowy ski slope |

## Results

| model | thinking off | reasoning effort low (the Co-Pilot default) | prompts sent back word for word |
|---|---|---|---|
| Qwen4, no adapter | 36/36 | 35/36 | 0 |
| Qwen4 + ui-agent v1 | 36/36 | 36/36 | 0 |
| Qwen4 + ui-agent v4 | 33/36 | 35/36 | 1 |
| **Qwen4 + ui-agent v5 (production)** | **28/36** | **30/36** | **5** |
| Qwen 3.8 27B + ui-agent-v9 (the previous daily driver) | 33/36 | 36/36 | 0 |

Production v5 was measured on :8080. Every other model was served by NInfer on GPU 0 with the production
flags and a 65,536 token window (`serve-gpu0.sh`, `serve-q38-gpu0.sh`). Across every v5 run on :8080
(142 edits, including the shorter first runs), v5 applied 117, or 82%, and sent the previous prompt back
unchanged 8 times. The base model applied 110 of 114 and never sent a prompt back unchanged.
`results-summary.txt` has every run.

The failures are not spread evenly. They cluster on the edits where the old item is named in the first
sentence of the prompt:

| edit | v5 on :8080, all runs | Qwen4, no adapter |
|---|---|---|
| put him in a hawaiian shirt and shorts instead | 2 of 16 | 12 of 12 |
| move her to a busy Tokyo street at night with neon signs | 8 of 16 | 12 of 12 |

## What the failure looks like

v5, "move her to a busy Tokyo street at night with neon signs" (thinking off). The first clause changed and
the rest of the wheat field prompt was kept:

> A woman in a flowing white sundress walking through a busy Tokyo street at night, her dress billowing
> slightly as she moves. She has long hair catching the breeze, arms relaxed at her sides or lightly
> brushing against the tall wheat stalks. The setting is a vast sunlit wheat field stretching to the
> horizon under a clear blue sky...

v5, "put him in a hawaiian shirt and shorts instead". The opening sentence still describes the suit, and
the shirt appears only later:

> A man in a navy business suit reading a newspaper in a coffee shop. He sits at a small wooden table by a
> large window... He wears a vibrant tropical Hawaiian shirt with a bold floral pattern...

In 7 runs v5 sent the previous suit prompt back word for word, and in 1 run it sent the beach prompt back
on the loft request. In 7 of those 8, when the tool answered, it called `aiGenerateImages` again with the
same prompt until the test stopped it after four calls. The production
duplicate check in `aiGenerateImages` compares prompts only within one turn, so the first copy reaches
ComfyUI and the same picture is rendered again. That matches "it fails to do so over and over".

The base model writes a new paragraph for the same request: "A middle-aged man in a vibrant tropical
Hawaiian shirt with bold hibiscus ... paired with relaxed khaki chino shorts, sits at a small wooden
table in a cozy coffee shop..."

## Why the adapter does this

- **The training data has no Co-Pilot conversations.** `ui-agent-v8-qwen38` has 1,280 rows. Every row is a
  single user turn with no system prompt and no tool call, and `max_seq_length` is 1,024 tokens. About 600
  rows are MiniMax H3 video prompts.
- **Its edit rows teach the model to keep the prompt and change one thing in place.** 147 rows start "Here
  is the image prompt we are working with:" and ask for a new camera angle. On average 58% of the words in
  each answer are copied from the given prompt, because a camera change should keep the subject, the
  clothes and the setting. 18 more rows are Flux edit instructions that say "keep the same ... clothing ...
  background". No row asks for a clothes or setting change that has to be made everywhere in the prompt.
- **The effect grows with how hard the adapter was trained on Qwen4.** v1 (rank 32, learning rate 1e-4,
  3 epochs) has none of it. v4 (rank 64, learning rate 3e-4, plus an expert LoRA) shows a little. v5 is v4
  trained 300 more steps with 4 copies of the camera cue rows, and it is clearly worse. Qwen 3.8 with v9,
  trained on the same dataset, does not do it. Qwen4 runs about 3 billion active parameters per token
  against Qwen 3.8's 27 billion, and the same training moves it further.
- **The anchor loss does not cover this case.** v4 and v5 were trained with a KL term toward the base
  model's first 48 tokens on Co-Pilot contexts (`qwen4-anchors-copilot.jsonl`). Those contexts are all first
  turns, so nothing held the adapter to the base model's behavior on a follow up edit.

## What is not the cause

- **Thinking.** On these tool turns the base model and v5 both write no reasoning at low effort, and the
  base model still applies every change. Thinking on with no effort set gave v5 13 of 14, within the range
  of its other runs. Thinking itself works: a plain question returns `reasoning_content`.
- **The system prompt and the turn reminder.** They were identical for every model, and the reminder
  already says to rewrite the whole prompt.
- **NInfer.** The base model and v1 were served by the same NInfer build with the same flags and passed.
- **Missing context.** The Co-Pilot replays every earlier tool call with its arguments, so the model can see
  the prompt it wrote before.

## Recommendation

1. **Train v6 from v5 with follow up edit turns in the anchor set, and grade every adapter with this test.**
   Extend `tools/qwen4-lora/build-anchors.cjs` to also build second turn contexts: a first image request,
   the base model's `aiGenerateImages` call, the production tool result, "Done.", then a change request like
   the ones above, with the base model's own reply as the anchor target. The base model applies 36 of 36
   changes, so anchoring to it keeps that behavior without writing new answers by hand. The copy happens in
   the opening words of the prompt, so the current 48 anchor tokens cover it. Add `edit-test.cjs` to
   `after-train.sh` with a gate of at least 35 of 36 with thinking off and at low effort and no prompt sent
   back word for word, next to the four instruments and the refusal test. If training rows are also wanted,
   they go through the Text LoRA Datasets page, and they need a `max_seq_length` long enough for a two turn
   conversation.
2. **A small backend check until v6 ships.** In `aiGenerateImages`, when the new prompt is the same as the
   last `aiGenerateImages` prompt in the conversation from an earlier turn (exact match, or `promptSimilarity`
   of 0.9 or more), return an error telling the model that the prompt did not change and that it must
   rewrite the whole prompt with the change applied everywhere. This only catches the word for word copy,
   which was 8 of the 25 v5 failures on :8080. It does not catch a prompt that changed one clause and kept
   the old setting.
3. **v4 instead of v5 is not a fix.** v4 is better on this test (33 and 35 of 36) but still sent one prompt
   back unchanged, and it misses the camera goal (92.9 against 94.53). v1 is perfect here but scores 86.3 on
   camera.

None of these were changed in this ticket. Production still serves v5.

## Files

| file | what it does |
|---|---|
| `edit-test.cjs` | the Co-Pilot edit test. `node edit-test.cjs --url http://localhost:8080 --label name --think on\|off [--effort low\|none] [--reps 3] [--out dir]`. Writes the full transcripts to `results/<label>.json` |
| `regrade.cjs` | regrades every saved result with the current grader and prints the table in `results-summary.txt` |
| `serve-gpu0.sh` | serves one Qwen4 `.ninfer` build on GPU 0, port 8181, production flags, 65,536 token window. Put `tools/ninfer/ninfer-gateway.cjs --port 8089 --upstream-port 8181` in front of it so Windows can reach it |
| `serve-q38-gpu0.sh` | the same for Qwen 3.8 27B with ui-agent-v9 |
| `compare-builds.sh` | serves each named Qwen4 build in turn and runs the test with thinking off and at low effort |
| `results-summary.txt` | the per run and per edit counts behind the tables above |
