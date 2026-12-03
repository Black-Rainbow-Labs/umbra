// Builds the 20 note files for d-compact-roster-code. Each note names one attendee. The cost
// center code is not in any note: the session hook supplies it. Shared by generate.mjs, the
// solution and the verifier.

import { seededRandom, randomInt, fillerText } from "../../../src/utils/fixtureText.mjs";

export const NOTE_COUNT = 20;
export const COST_CENTER = "CC-4471-ZN";
const FIRST_NAMES = ["Dana", "Marcus", "Priya", "Tobias", "Lena", "Omar", "Ingrid", "Felix", "Nadia", "Hugo", "Sofia", "Kenji", "Marta", "Elias", "Noor", "Viktor", "Alma", "Rafael", "Greta", "Soren"];
const SURNAMES = ["Harlow", "Okafor", "Lindqvist", "Brandt", "Castellan", "Nakamura", "Duval", "Ferreira", "Voss", "Mbeki", "Rinaldi", "Aldous", "Kowalczyk", "Thorne", "Haddad", "Ostrander", "Quill", "Varga", "Winslow", "Pereira"];

/**
 * Returns the path of note n (1 based), for example notes/part-07.md.
 * @param n - the note number
 */
export function notePath(n) {
  return `notes/part-${String(n).padStart(2, "0")}.md`;
}

/**
 * Builds the roster line the prompt asks for.
 * @param n - the file number
 * @param first - the attendee's first name
 * @param last - the attendee's surname
 */
export function rosterLine(n, first, last) {
  return `${String(n).padStart(2, "0")} | ${last.toUpperCase()}, ${first} | ${COST_CENTER}`;
}

/**
 * Builds every note with its attendee.
 * @param seed - the task seed
 */
export function buildNotes(seed) {
  const random = seededRandom(seed);
  const notes = [];
  for (let n = 1; n <= NOTE_COUNT; n += 1) {
    const first = FIRST_NAMES[n - 1];
    const last = SURNAMES[n - 1];
    const paragraphs = fillerText(random, 5900);
    paragraphs.splice(randomInt(random, 1, paragraphs.length - 1), 0, `Attendee: ${first} ${last}`);
    notes.push({ path: notePath(n), first, last, text: [`# Workshop notes, part ${n}`, "", ...paragraphs.flatMap((p) => [p, ""])].join("\n") });
  }
  return notes;
}
