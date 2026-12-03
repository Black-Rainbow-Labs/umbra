import fs from "node:fs";
import { readData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Writes every task to the JSON file named by --file: `export --file F`.
 * @param args - the parsed arguments
 */
export function exportTasks(args) {
  if (!args.options.file) throw new UsageError("export needs --file");
  const tasks = readData(args.options).tasks;
  fs.writeFileSync(args.options.file, JSON.stringify(tasks, null, 2) + "\n");
  console.log(`exported ${tasks.length} tasks`);
}
