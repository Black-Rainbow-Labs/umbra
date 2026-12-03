import { findTask, readData, today, writeData } from "../store.mjs";
import { addDays, parseWholeDays } from "../dates.mjs";
import { setting } from "../config.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Moves the due date of an open task later by `--days` days (the snoozeDays setting when not given), counting from
 * its due date, or from today when it has none: `snooze <id> [--days N]`. The task keeps its id and its record.
 * @param args - the parsed arguments
 */
export function snooze(args) {
  if (args.positional.length === 0) throw new UsageError("snooze needs an id");
  const days = args.options.days === undefined ? setting("snoozeDays") : parseWholeDays(args.options.days, "--days");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  task.due = addDays(task.due || today(args.options), days);
  writeData(args.options, data);
  console.log("snoozed 1 tasks");
}
