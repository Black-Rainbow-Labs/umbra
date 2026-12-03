import { readData } from "../store.mjs";
import { setting } from "../config.mjs";

/**
 * Prints the open tasks, one line `<id> <due or -> <title>`, earliest due date first and tasks without a date last.
 * A repeating task ends its line with `(every DAYS days)`.
 * @param args - the parsed arguments
 */
export function list(args) {
  const open = readData(args.options).tasks.filter((task) => task.status === "open");
  open.sort((a, b) => (a.due || "9999-99-99").localeCompare(b.due || "9999-99-99") || a.id - b.id);
  for (const task of open.slice(0, setting("listLimit"))) {
    console.log(`${task.id} ${task.due || "-"} ${task.title}${task.repeat ? ` (every ${task.repeat} days)` : ""}`);
  }
}
