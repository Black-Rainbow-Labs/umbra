import { addTask, findTask, readData, today, writeData } from "../store.mjs";
import { addDays } from "../dates.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Adds the next task for a finished repeating task: same title and tags, due DAYS days after today, repeating, and
 * pointing at the finished task by `repeatOf`.
 * @param data - the object returned by readData
 * @param finished - the task that was just marked done
 * @param date - today as YYYY-MM-DD
 */
function addNextOccurrence(data, finished, date) {
  const next = addTask(data, { title: finished.title, due: addDays(date, finished.repeat) });
  next.tags = [...finished.tags];
  next.repeat = finished.repeat;
  next.repeatOf = finished.id;
  delete finished.repeat;
}

/**
 * Marks a task as finished today: `done <id>`. A repeating task gets a new task for its next occurrence.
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
  task.status = "done";
  task.doneOn = today(args.options);
  if (task.repeat) addNextOccurrence(data, task, task.doneOn);
  writeData(args.options, data);
  console.log("done 1 tasks");
}
