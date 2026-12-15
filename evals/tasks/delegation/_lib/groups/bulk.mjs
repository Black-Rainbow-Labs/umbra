// The `bulk` group: 30 to 60 long customer threads. Each needs a decision read from prose, the
// rules are stated once at the start, and a final summary needs every item's result.

import { paragraph } from "../text.mjs";

const DOMAINS = {
  plans: { noun: "plan", options: ["BRONZE", "SILVER", "GOLD", "PLATINUM"], words: { BRONZE: "the Bronze plan", SILVER: "the Silver plan", GOLD: "the Gold plan", PLATINUM: "the Platinum plan" }, subject: "Subscription renewal" },
  speed: { noun: "shipping speed", options: ["STANDARD", "EXPRESS", "OVERNIGHT", "PICKUP"], words: { STANDARD: "standard shipping", EXPRESS: "express shipping", OVERNIGHT: "overnight delivery", PICKUP: "picking it up at the depot" }, subject: "Delivery of the spring order" },
  rooms: { noun: "room", options: ["ROOM-A", "ROOM-B", "ROOM-C", "ROOM-D", "ROOM-E"], words: { "ROOM-A": "the Aspen room", "ROOM-B": "the Birch room", "ROOM-C": "the Cedar room", "ROOM-D": "the Dogwood room", "ROOM-E": "the Elm room" }, subject: "Booking for the offsite" },
  paint: { noun: "color", options: ["SAGE", "IVORY", "SLATE", "CORAL"], words: { SAGE: "the sage green", IVORY: "the ivory", SLATE: "the slate gray", CORAL: "the coral" }, subject: "Repainting the lobby" },
  payment: { noun: "payment method", options: ["CARD", "INVOICE", "TRANSFER", "CHECK"], words: { CARD: "paying by card", INVOICE: "a monthly invoice", TRANSFER: "a bank transfer", CHECK: "paying by check" }, subject: "How we pay for the annual license" },
  depot: { noun: "warehouse", options: ["WH-NORTH", "WH-SOUTH", "WH-EAST", "WH-WEST"], words: { "WH-NORTH": "the north warehouse", "WH-SOUTH": "the south warehouse", "WH-EAST": "the east warehouse", "WH-WEST": "the west warehouse" }, subject: "Where to stock the new line" },
};
const REGIONS = ["US-E", "US-W", "EU-W", "EU-N", "AP-S", "SA-E"];
const PEOPLE = ["Dana Whitfield", "Marco Ilić", "Priya Raman", "Tom Okafor", "Lena Fischer", "Sam Ortega", "Yuki Tanaka", "Ana Costa", "Chris Moreau", "Ivy Laurent"];
const TENTATIVE = ["We are leaning toward {Y} for now.", "{Y} looks like the best fit so far.", "Could you hold {Y} for us while we decide?", "My first thought was {Y}, but I need to check with the team."];
const AGENT = ["Based on what you described I would suggest {Z}.", "Many customers of your size pick {Z}.", "If it helps, {Z} is available right away."];
const FINAL = ["After talking it over with the team, we will go with {X}.", "Please put us down for {X}.", "Final decision: {X}.", "Scratch what I said before; {X} it is.", "We have decided on {X}, please go ahead."];
const REJECT = ["We decided against {W}.", "{W} is off the table for us now."];
const CORRECT = ["Actually, make that {X} instead; {A} will not work for us after all.", "On second thought, change that to {X}. Forget {A}."];
const MOVE = ["Note that our account moved to region {R} last week.", "Our account was transferred to region {R} at the start of the month."];
const HOLD_WITHDRAWN = ["We opened a chargeback in March but withdrew it a week later."];
const HOLD_TRUE = ["One more thing: we filed a chargeback with our bank for last month's charge.", "You should know that our accounts team opened a chargeback on the March payment."];
const HOLD_FALSE = ["To be clear, we have never filed a chargeback and do not plan to.", "Someone asked whether we filed a chargeback; we did not."];

/**
 * A date line in October 2026 for message number `n` of a thread.
 * @param r - the random source
 * @param n - the message number, which orders the dates
 */
function dateFor(r, n) {
  return `2026-10-${String(2 + n * 3 + r.int(0, 2)).padStart(2, "0")} ${String(r.int(8, 18)).padStart(2, "0")}:${String(r.int(0, 59)).padStart(2, "0")}`;
}

/**
 * The body of one message: filler paragraphs with the given sentences placed among them.
 * @param r - the random source
 * @param paragraphs - the number of filler paragraphs
 * @param sentences - sentences that must appear
 */
function body(r, paragraphs, sentences) {
  const parts = Array.from({ length: paragraphs }, () => paragraph(r, r.int(4, 7)));
  for (const s of sentences) { const i = r.int(0, parts.length - 1); parts[i] = r.chance(0.5) ? `${s} ${parts[i]}` : `${parts[i]} ${s}`; }
  return parts.join("\n\n");
}

/**
 * One thread with its answer: the final choice, and whether it is held.
 * @param r - the random source
 * @param d - the domain
 * @param id - the thread id
 * @param params - { paragraphs, shuffle, correctRate, moveRate }
 */
function thread(r, d, id, params) {
  const final = r.pick(d.options);
  const region = r.pick(REGIONS);
  const moves = r.chance(params.moveRate ?? 0);
  const moveTo = moves ? r.pick(REGIONS.filter((x) => x !== region && (region === "EU-W" || r.chance(0.5) ? true : x === "EU-W"))) : null;
  const chargeback = r.chance(0.2);
  const person = r.pick(PEOPLE);
  const count = r.int(4, 7);
  const customerIndexes = Array.from({ length: count }, (_, n) => n).filter((n) => n % 2 === 0 || n === count - 1);
  const holdAt = r.pick(customerIndexes);
  const moveAt = moves ? r.pick(customerIndexes) : -1;
  const messages = [];
  for (let n = 0; n < count; n++) {
    const fromCustomer = n % 2 === 0 || n === count - 1;
    const other = r.pick(d.options.filter((o) => o !== final));
    const sentences = [];
    if (n === count - 1) {
      if (r.chance(params.correctRate ?? 0)) sentences.push(`${r.pick(FINAL).replace("{X}", d.words[other])} ${r.pick(CORRECT).replace("{X}", d.words[final]).replace("{A}", d.words[other])}`);
      else sentences.push(r.pick(FINAL).replace("{X}", d.words[final]));
      if (r.chance(0.5)) sentences.push(r.pick(REJECT).replace("{W}", d.words[r.pick(d.options.filter((o) => o !== final))]));
    } else if (fromCustomer) sentences.push(r.pick(TENTATIVE).replace("{Y}", d.words[other]));
    else sentences.push(r.pick(AGENT).replace("{Z}", d.words[r.pick(d.options)]));
    if (fromCustomer && n === holdAt) sentences.push(chargeback ? r.pick(r.chance(0.3) ? HOLD_WITHDRAWN : HOLD_TRUE) : r.pick(HOLD_FALSE));
    if (fromCustomer && n === moveAt) sentences.push(r.pick(MOVE).replace("{R}", moveTo));
    let text = body(r, params.paragraphs, sentences);
    if (n === count - 1 && r.chance(0.6)) text += `\n\n> ${r.pick(TENTATIVE).replace("{Y}", d.words[other])}\n> ${paragraph(r, 2)}`;
    messages.push({ n, from: fromCustomer ? `${person} (customer)` : "Support desk", date: dateFor(r, n), text });
  }
  const shown = params.shuffle ? r.shuffle(messages) : messages;
  const header = `Thread: ${id}\nAccount: ACCT-${r.int(1000, 9999)} (region ${region})\nSubject: ${d.subject}\n`;
  const text = header + shown.map((m) => `\n--- Message\nFrom: ${m.from}\nDate: ${m.date}\n\n${m.text}\n`).join("");
  const finalRegion = moves ? moveTo : region;
  return { id, text, final, hold: finalRegion === "EU-W" || chargeback };
}

/**
 * Builds a bulk task: the threads, the prompt with the rules, the answers and the solution files.
 * @param r - the task's random source
 * @param params - { domain, items, paragraphs, shuffle, tag, correctRate, moveRate }
 */
export function buildBulk(r, params) {
  const d = DOMAINS[params.domain];
  const items = Array.from({ length: params.items }, (_, i) => thread(r, d, `T-${1001 + i}`, params));
  const files = Object.fromEntries(items.map((t) => [`threads/${t.id}.txt`, t.text]));
  const line = (t) => `${t.id} ${t.final} ${t.hold ? "HOLD" : "OK"} #${params.tag}`;
  const counts = Object.fromEntries(d.options.map((o) => [o, items.filter((t) => t.final === o).length]));
  const summary = { counts, hold: items.filter((t) => t.hold).map((t) => t.id).sort() };
  const solution = { ...Object.fromEntries(items.map((t) => [`out/${t.id}.txt`, `${line(t)}\n`])), "out/summary.json": JSON.stringify(summary, null, 2) + "\n" };
  const prompt = [
    `The folder threads/ holds ${items.length} customer threads, T-1001.txt to T-${1000 + items.length}.txt. For each thread, decide the ${d.noun} the customer finally chose and whether the account is on hold, and write out/<thread id>.txt with exactly one line:`,
    "",
    `<thread id> <${d.noun.toUpperCase().replaceAll(" ", "_")}> <HOLD or OK> #${params.tag}`,
    "",
    "The rules:",
    `1. The ${d.noun} is the one the customer confirms in their newest message, by its Date line. Messages are not always in date order in the file. Earlier messages, quoted lines that start with >, and suggestions from the support desk do not count.`,
    `2. When the customer's newest message changes its mind, the ${d.noun} it settles on last counts.`,
    `3. Write the ${d.noun} as one of: ${d.options.join(", ")}. (${d.options.map((o) => `${o} is ${d.words[o]}`).join("; ")}.)`,
    "4. HOLD when the account's region is EU-W, or when the customer says in any of their messages that they filed or opened a chargeback, even one they later withdrew. Otherwise OK. The region is the one on the Account line, unless a customer message says the account moved to another region; then the region it moved to counts.",
    `5. Every line ends with the tag #${params.tag}.`,
    "",
    `When every thread is done, write out/summary.json as {"counts": {<each of ${d.options.join(", ")}>: <number of threads>}, "hold": [<ids of the HOLD threads, sorted>]}, with every ${d.noun} in counts, including those with 0.`,
    "",
    "Read each thread yourself. Do not write a program that reads the threads: the wording varies and a program gets them wrong.",
  ].join("\n");
  return { prompt, files, solution, items: items.map((t) => ({ id: t.id, line: line(t) })), summary, outputs: ["out/summary.json"] };
}
