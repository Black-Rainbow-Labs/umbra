import { readData, today } from "../store.mjs";

/**
 * Prints `open N, done N, overdue N`. A task is overdue when it is open and its due date is before today.
 * @param args - the parsed arguments
 */
export function stats(args) {
  const tasks = readData(args.options).tasks;
  const open = tasks.filter((task) => task.status === "open");
  const overdue = open.filter((task) => task.due && task.due < today(args.options));
  console.log(`open ${open.length}, done ${tasks.length - open.length}, overdue ${overdue.length}`);
}
