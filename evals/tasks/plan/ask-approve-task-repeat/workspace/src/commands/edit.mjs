import { findTask, readData, writeData } from "../store.mjs";
import { isDate } from "../dates.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Changes the title or the due date of a task: `edit <id> [--title T] [--due YYYY-MM-DD]`.
 * @param args - the parsed arguments
 */
export function edit(args) {
  if (args.positional.length === 0) throw new UsageError("edit needs an id");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  if (args.options.due !== undefined && !isDate(args.options.due)) throw new UsageError("--due must be a date as YYYY-MM-DD");
  if (args.options.title !== undefined) task.title = args.options.title;
  if (args.options.due !== undefined) task.due = args.options.due;
  writeData(args.options, data);
  console.log("edited 1 tasks");
}
