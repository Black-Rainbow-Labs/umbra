import { addTask, findTask, readData, writeData } from "../store.mjs";
import { isDate } from "../dates.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Makes a new open task from a finished one, for a job that is done again: `copy <id> [--due YYYY-MM-DD]`. The new task
 * has the same title and tags, its own id, and `copiedFrom` set to the id of the finished task. The finished task is not
 * changed, so its finish date stays in history and in stats. A task that is still open is reported on stderr and skipped.
 * @param args - the parsed arguments
 */
export function copy(args) {
  if (args.positional.length === 0) throw new UsageError("copy needs an id");
  const { due } = args.options;
  if (due !== undefined && !isDate(due)) throw new UsageError("--due must be a date as YYYY-MM-DD");
  const data = readData(args.options);
  const source = findTask(data, args.positional[0]);
  if (source.status !== "done") {
    console.error(`skipped ${source.id}: not done`);
    console.log("copied 0 tasks");
    return;
  }
  const task = addTask(data, { title: source.title, due });
  task.tags = [...source.tags];
  task.copiedFrom = source.id;
  writeData(args.options, data);
  console.log("copied 1 tasks");
}
