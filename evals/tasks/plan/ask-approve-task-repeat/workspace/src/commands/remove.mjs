import { findTask, readData, writeData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Deletes one task from the list: `remove <id>`. Its id is never reused.
 * @param args - the parsed arguments
 */
export function remove(args) {
  if (args.positional.length === 0) throw new UsageError("remove needs an id");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  data.tasks = data.tasks.filter((candidate) => candidate !== task);
  writeData(args.options, data);
  console.log("removed 1 tasks");
}
