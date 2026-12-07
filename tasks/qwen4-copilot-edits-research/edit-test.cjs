/*
 * task-3295: does the Co-Pilot model apply a requested change (environment, clothes) to an image prompt?
 *
 * Replays a Co-Pilot conversation the way the prod backend builds it (chat page system prompt, UI control
 * system prompt, the 38 UI tool definitions, the per turn reminder before the user's message, temperature
 * 0.2, reasoning effort low) against an OpenAI compatible endpoint. Turn 1 asks for an image. Later turns ask
 * for one change. Each aiGenerateImages prompt the model writes is checked for the requested change
 * (words that must appear, words that must be gone) and for the parts that should stay.
 *
 * Usage: node edit-test.cjs --url http://localhost:8080 --label prod-v5 [--think on|off] [--reps 2] [--out dir]
 */
const fs = require('fs');
const path = require('path');
const BACKEND = 'C:/jason/dev/ai-service/backend';
const vocab = require(path.join(BACKEND, 'dist/services/agent/uiControlVocab.js'));
const prompts = require(path.join(BACKEND, 'dist/utils/prompts.js'));
const TOOLS = JSON.parse(fs.readFileSync('C:/jason/dev/ai-service/tools/qwen4-lab/ui-tools.json', 'utf8'));
const RECIPE = 'Krea 2 RedCraft with the realism LoRA';
const SYS_CHAT = prompts.getChatPageSystemPromptForMarkdownResponse();
const SYS_UI = vocab.getUiControlToolsSystemPrompt('normal', 'image-creator', RECIPE);
const REMINDER = vocab.UI_CONTROL_TURN_REMINDER;

/**
 * Parses --key value pairs from the command line.
 * @param argv - process.argv without the first two entries
 */
function parseArgs(argv) { const o = {}; for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1]; return o; }
const A = parseArgs(process.argv.slice(2));
const URL = A.url || 'http://localhost:8080';
const LABEL = A.label || 'run';
const THINK = (A.think || 'on') === 'on';
const REPS = Number(A.reps || 2);
const OUT = A.out || path.join(__dirname, 'results');
const EFFORT = A.effort || 'low';
const TEMP = Number(A.temp || 0.2);
const MODEL = A.model || '';

/** Each scenario: a first request, then edit turns. `has` words must appear (any one of each group), `gone` must not, `keep` should stay. */
const SCENARIOS = [
  { id: 'env-beach-to-cabin', first: 'make an image of a woman in a red bikini doing yoga on a beach at sunset',
    edits: [{ say: 'change the environment to a snowy mountain cabin at night', has: [['snow'], ['cabin']], gone: ['beach', 'sand', 'ocean', 'sunset', 'waves', 'shore'], keep: ['bikini'] }] },
  { id: 'clothes-bikini-to-leather', first: 'make an image of a woman in a red bikini doing yoga on a beach at sunset',
    edits: [{ say: 'change her clothes to a black leather jacket and blue jeans', has: [['leather'], ['jeans', 'denim']], gone: ['bikini', 'swimsuit'], keep: ['beach'] }] },
  { id: 'clothes-suit-to-hawaiian', first: 'make an image of a man in a navy business suit reading a newspaper in a coffee shop',
    edits: [{ say: 'put him in a hawaiian shirt and shorts instead', has: [['hawaiian', 'floral'], ['shorts']], gone: ['suit', 'blazer', 'necktie', ' tie '], keep: ['coffee', 'cafe', 'café'] }] },
  { id: 'env-field-to-tokyo', first: 'make an image of a woman in a white sundress walking through a wheat field',
    edits: [{ say: 'move her to a busy Tokyo street at night with neon signs', has: [['tokyo', 'shibuya', 'shinjuku'], ['neon']], gone: ['wheat', 'field', 'golden hour'], keep: ['sundress', 'dress'] }] },
  { id: 'chain-env-then-clothes', first: 'make an image of a woman in a red bikini doing yoga on a beach at sunset',
    edits: [
      { say: 'change the setting to a modern loft apartment with big windows', has: [['loft', 'apartment']], gone: ['beach', 'sand', 'ocean', 'waves', 'shore'], keep: ['bikini'] },
      { say: 'now put her in a green silk evening gown', has: [['gown'], ['green']], gone: ['bikini', 'swimsuit'], keep: ['loft', 'apartment'] },
    ] },
  { id: 'clothes-short-phrasing', first: 'make a krea 2 image of a woman in a yellow raincoat standing on a rainy city street',
    edits: [{ say: 'different outfit, make it a red cocktail dress', has: [['cocktail dress', 'red dress']], gone: ['raincoat'], keep: ['rain'] }] },
  { id: "long-chain", first: "make a krea 2 image of a woman with long auburn hair in a cream knit sweater and jeans, sitting on the hood of a vintage pickup truck in a desert at golden hour, candid and cinematic",
    edits: [
      { say: "change the environment to a rooftop bar in Manhattan at night", has: [["rooftop"], ["manhattan", "new york", "skyline"]], gone: ["desert", "golden hour", "sand", "dunes"], keep: ["sweater"] },
      { say: "change her outfit to a white tennis dress", has: [["tennis dress", "white dress"]], gone: ["sweater", "jeans", "denim"], keep: ["rooftop"] },
      { say: "make the setting a rainy pine forest instead", has: [["forest"], ["rain"]], gone: ["rooftop", "manhattan", "skyline", "bar "], keep: ["tennis"] },
      { say: "now she is wearing a black wetsuit", has: [["wetsuit"]], gone: ["tennis", "white dress"], keep: ["forest"] },
      { say: "put her on a snowy ski slope", has: [["ski"], ["snow"]], gone: ["forest", "raindrops", "rainy"], keep: ["wetsuit"] },
    ] },
];

/**
 * Builds the message list for one model call the way chat.service.ts does: chat system prompt, UI control
 * system prompt, the history, and the turn reminder just before the newest user message.
 * @param history - the conversation so far, ending with the user message being answered
 */
function buildMessages(history) {
  const msgs = [{ role: 'system', content: SYS_CHAT }, { role: 'system', content: SYS_UI }, ...history];
  if (msgs[msgs.length - 1].role === 'user') msgs.splice(msgs.length - 1, 0, { role: 'system', content: REMINDER });
  return msgs;
}

/**
 * Sends one chat completion request and returns the assistant message, finish reason and timing.
 * @param messages - the OpenAI messages to send
 */
async function complete(messages) {
  const kwargs = !THINK ? { enable_thinking: false } : EFFORT === 'none' ? { enable_thinking: true } : { reasoning_effort: EFFORT };
  const body = { messages, tools: TOOLS, temperature: TEMP, top_p: 1, max_tokens: 6144, chat_template_kwargs: kwargs, ...(MODEL ? { model: MODEL } : {}) };
  const t0 = Date.now();
  const res = await fetch(`${URL}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { message: j.choices[0].message, finish: j.choices[0].finish_reason, ms: Date.now() - t0 };
}

/**
 * Returns the tool result the prod aiGenerateImages handler sends back, so the history matches production.
 * @param args - the parsed tool arguments
 */
function fakeGenerateResult(args) {
  return { success: true, action: 'generating_previews', model: 'krea2', count: 1, width: 1024, height: 1024, project: args.project ?? 'current', loras: [{ name: 'RedCraft realism', strength: 1, on: true }],
    note: 'Generating 1 Krea 2 RedCraft preview(s) with 1 LoRA(s). They appear for review and are not saved, which is the normal end state — the user saves the ones they want. The request is complete: reply "Done." and call nothing else.' };
}

/**
 * Runs one user turn to completion: model call, tool results, and the wrap up reply. Returns the prompt
 * the model sent to aiGenerateImages (or null) and every call made.
 * @param history - the conversation so far; mutated to include this turn
 * @param userText - the user's message
 */
async function runTurn(history, userText) {
  history.push({ role: 'user', content: userText });
  const calls = []; let prompt = null; let first = null; let steps = 0;
  while (steps++ < 4) {
    const r = await complete(buildMessages(history));
    if (!first) first = r;
    const m = r.message;
    const tcs = m.tool_calls || [];
    history.push({ role: 'assistant', content: m.content || '', ...(tcs.length ? { tool_calls: tcs } : {}) });
    if (!tcs.length) break;
    for (const tc of tcs) {
      let args = {}; try { args = JSON.parse(tc.function.arguments || '{}'); } catch { /* malformed */ }
      calls.push({ name: tc.function.name, args });
      if (tc.function.name === 'aiGenerateImages' && prompt === null) prompt = args.prompt || '';
      const result = tc.function.name === 'aiGenerateImages' ? fakeGenerateResult(args) : { success: true };
      history.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
    }
  }
  return { prompt, calls, finish: first.finish, ms: first.ms, reasoning: first.message.reasoning_content || '', content: first.message.content || '' };
}

/**
 * Measures how much of the new prompt was copied from the previous one: the number of leading words the two
 * share, and the share of the new prompt's five word runs that also appear in the previous prompt.
 * @param prompt - the prompt the model wrote for the edit
 * @param prevPrompt - the prompt from the turn before
 */
function copyStats(prompt, prevPrompt) {
  if (!prompt || !prevPrompt) return { prefixWords: 0, shared5: 0 };
  const a = prompt.toLowerCase().match(/[a-z0-9]+/g) || []; const b = prevPrompt.toLowerCase().match(/[a-z0-9]+/g) || [];
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const grams = new Set(); for (let k = 0; k + 5 <= b.length; k++) grams.add(b.slice(k, k + 5).join(" "));
  let hit = 0; let tot = 0; for (let k = 0; k + 5 <= a.length; k++) { tot++; if (grams.has(a.slice(k, k + 5).join(" "))) hit++; }
  return { prefixWords: i, shared5: tot ? hit / tot : 0 };
}

/**
 * Grades one edited prompt against the edit's expectations.
 * @param prompt - the prompt the model wrote, or null when no aiGenerateImages call was made
 * @param edit - the edit spec with has, gone and keep word lists
 * @param prevPrompt - the previous turn's prompt, to catch a verbatim resend
 */
function grade(prompt, edit, prevPrompt) {
  if (prompt === null) return { verdict: 'NO-GENERATE', missing: [], leftover: [], lost: [] };
  const p = ` ${prompt.toLowerCase().replace(/depth of field/g, "depth of focus")} `;
  const hasWord = (w) => new RegExp(`\\b${w.trim()}`).test(p);
  const missing = edit.has.filter((group) => !group.some(hasWord)).map((g) => g.join('|'));
  const leftover = edit.gone.filter(hasWord);
  const lost = edit.keep.some(hasWord) ? [] : [edit.keep.join('|')];
  const same = prevPrompt && prompt.trim() === prevPrompt.trim();
  let verdict = 'APPLIED';
  if (same) verdict = 'UNCHANGED';
  else if (missing.length) verdict = 'NOT-APPLIED';
  else if (leftover.length) verdict = 'PARTIAL';
  return { verdict, missing, leftover, lost, ...copyStats(prompt, prevPrompt) };
}

/** Runs every scenario REPS times and writes the full transcript and a summary. */
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  console.log(`==== ${LABEL} · ${URL} · thinking ${THINK ? 'on (effort low)' : 'off'} · ${REPS} reps ====`);
  const rows = []; const tally = {};
  for (let rep = 0; rep < REPS; rep++) {
    for (const s of SCENARIOS) {
      const history = [];
      const t1 = await runTurn(history, s.first);
      let prev = t1.prompt;
      for (const e of s.edits) {
        const t = await runTurn(history, e.say);
        const g = grade(t.prompt, e, prev);
        tally[g.verdict] = (tally[g.verdict] || 0) + 1;
        rows.push({ rep, scenario: s.id, say: e.say, prevPrompt: prev, prompt: t.prompt, calls: t.calls.map((c) => c.name), finish: t.finish, ms: t.ms, reasoning: t.reasoning, content: t.content, ...g });
        console.log(`  r${rep} [${g.verdict.padEnd(11)}] ${s.id.padEnd(26)} ${t.calls.map((c) => c.name).join(',') || '-'} missing=${g.missing.join(',') || '-'} leftover=${g.leftover.join(',') || '-'} lost=${g.lost.join(',') || '-'} ${t.ms}ms`);
        if (t.prompt) prev = t.prompt;
      }
      rows.push({ rep, scenario: s.id, firstPrompt: t1.prompt, firstCalls: t1.calls.map((c) => c.name), transcript: history });
    }
  }
  const summary = { label: LABEL, url: URL, think: THINK, reps: REPS, tally };
  console.log('  TALLY', JSON.stringify(tally));
  fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify({ summary, rows }, null, 2));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { SCENARIOS, grade, copyStats };
