import { readData } from "../store.mjs";

/**
 * Lists every completion as `{ date, task }`: the finished date of each done task, and each date in the completions of a
 * repeating task.
 * @param tasks - the tasks in tasks.json
 */
function completionsOf(tasks) {
  const rows = [];
  for (const task of tasks) {
    if (task.status === "done") rows.push({ date: task.doneOn, task });
    for (const date of task.completions || []) rows.push({ date, task });
  }
  return rows;
}

/**
 * Prints every completion, one line `<date finished> <id> <title>`, oldest first. The weekly report reads this output.
 * @param args - the parsed arguments
 */
export function history(args) {
  const rows = completionsOf(readData(args.options).tasks);
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.task.id - b.task.id);
  for (const row of rows) console.log(`${row.date} ${row.task.id} ${row.task.title}`);
}
