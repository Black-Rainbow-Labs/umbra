import { findTask, readData, writeData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Makes a finished task open again and clears its finished date: `reopen <id>`.
 * @param args - the parsed arguments
 */
export function reopen(args) {
  if (args.positional.length === 0) throw new UsageError("reopen needs an id");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  task.status = "open";
  task.doneOn = null;
  writeData(args.options, data);
  console.log("reopened 1 tasks");
}
