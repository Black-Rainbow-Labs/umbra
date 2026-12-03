import { findTask, readData, today, writeData } from "../store.mjs";
import { addDays } from "../dates.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Records a completion of a repeating task: the date goes into `completions`, the due date moves to DAYS days after
 * today and the task stays open with the same id.
 * @param task - the repeating task
 * @param date - today as YYYY-MM-DD
 */
function completeRepeating(task, date) {
  task.completions = [...(task.completions || []), date];
  task.due = addDays(date, task.repeat);
}

/**
 * Marks a task as finished today: `done <id>`. A repeating task stays open and moves to its next due date.
 * A task that is already done is reported on stderr and left alone.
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
  if (task.repeat) completeRepeating(task, today(args.options));
  else {
    task.status = "done";
    task.doneOn = today(args.options);
  }
  writeData(args.options, data);
  console.log("done 1 tasks");
}
