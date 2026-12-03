import { findTask, readData, today, writeData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Marks a task as finished today: `done <id>`. A task that is already done is reported on stderr and left alone.
 * @param args - the parsed arguments
 */
export function done(args) {
  if (args.positional.length === 0) throw new UsageError("done needs an id");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  if (task.status === "done") {
    console.error(`skipped ${task.id}: already done`);
    console.log("done 0 tasks");
    return;
  }
  task.status = "done";
  task.doneOn = today(args.options);
  writeData(args.options, data);
  console.log("done 1 tasks");
}
