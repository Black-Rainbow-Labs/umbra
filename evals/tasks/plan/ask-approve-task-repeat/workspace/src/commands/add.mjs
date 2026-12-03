import { addTask, readData, writeData } from "../store.mjs";
import { isDate } from "../dates.mjs";
import { setting } from "../config.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Creates a task: `add --title T [--due YYYY-MM-DD]`.
 * @param args - the parsed arguments
 */
export function add(args) {
  const { title, due } = args.options;
  if (!title) throw new UsageError("add needs --title");
  if (title.length > setting("maxTitleLength")) throw new UsageError("title is too long");
  if (due !== undefined && !isDate(due)) throw new UsageError("--due must be a date as YYYY-MM-DD");
  const data = readData(args.options);
  addTask(data, { title, due });
  writeData(args.options, data);
  console.log("added 1 tasks");
}
