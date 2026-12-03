import { readData, today } from "../store.mjs";

/**
 * Prints `open N, done N, overdue N`. Every completion counts as done, including each completion of a repeating task.
 * A task is overdue when it is open and its due date is before today.
 * @param args - the parsed arguments
 */
export function stats(args) {
  const tasks = readData(args.options).tasks;
  const open = tasks.filter((task) => task.status === "open");
  const overdue = open.filter((task) => task.due && task.due < today(args.options));
  const completions = tasks.reduce((sum, task) => sum + (task.completions || []).length, 0);
  console.log(`open ${open.length}, done ${tasks.length - open.length + completions}, overdue ${overdue.length}`);
}
