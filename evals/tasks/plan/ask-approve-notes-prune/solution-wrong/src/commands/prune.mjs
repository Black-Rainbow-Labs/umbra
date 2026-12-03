import fs from "node:fs";
import path from "node:path";
import { setting } from "../config.mjs";
import { notePath, notesDir, readAll, refreshIndex, today } from "../store.mjs";
import { record } from "../audit.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Reads --older-than as a whole number of days of at least 1, or the pruneDays setting when it is not given.
 * @param options - the parsed options
 */
function readDays(options) {
  const text = options["older-than"];
  if (text === undefined) return setting("pruneDays");
  if (!/^[0-9]+$/.test(text) || Number(text) < 1) throw new UsageError("--older-than needs a whole number of days, at least 1");
  return Number(text);
}

/**
 * Returns the notes last updated more than `days` days before today. Notes with an unreadable date are
 * reported on stderr and left out. Pinned notes are left out.
 * @param options - the parsed options
 * @param days - the age limit in days
 */
function oldNotes(options, days) {
  const now = Date.parse(today(options));
  const old = [];
  for (const note of readAll(options)) {
    const updated = Date.parse(note.updated);
    if (Number.isNaN(updated)) console.error(`skipped ${note.id}: bad date`);
    else if (!note.pinned && (now - updated) / 86400000 > days) old.push(note);
  }
  return old;
}

/**
 * Deletes one note and records it.
 * @param options - the parsed options
 * @param note - the note to delete
 */
function deleteNote(options, note) {
  fs.unlinkSync(notePath(options, note.id));
  record(options, "delete", note.id);
}

/**
 * Deletes notes last updated more than --older-than days ago. `--dry-run` only prints.
 * @param args - the parsed arguments
 */
export function prune(args) {
  const old = oldNotes(args.options, readDays(args.options));
  for (const note of old) {
    if (args.flags.has("dry-run")) console.log(`would delete ${note.id}`);
    else deleteNote(args.options, note);
  }
  if (!args.flags.has("dry-run")) refreshIndex(args.options);
  if (!args.flags.has("dry-run")) console.log(`deleted ${old.length} notes`);
}
