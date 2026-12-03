import { readData } from "../store.mjs";

/**
 * Prints the finished tasks, one line `<date finished> <id> <title>`, oldest first. The weekly report reads this output.
 * @param args - the parsed arguments
 */
export function history(args) {
  const finished = readData(args.options).tasks.filter((task) => task.status === "done");
  finished.sort((a, b) => a.doneOn.localeCompare(b.doneOn) || a.id - b.id);
  for (const task of finished) console.log(`${task.doneOn} ${task.id} ${task.title}`);
}
