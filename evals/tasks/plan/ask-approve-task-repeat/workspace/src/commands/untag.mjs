import { findTask, readData, writeData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Removes a tag from a task: `untag <id> <tag>`.
 * @param args - the parsed arguments
 */
export function untag(args) {
  if (args.positional.length < 2) throw new UsageError("untag needs an id and a tag");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  task.tags = task.tags.filter((name) => name !== args.positional[1]);
  writeData(args.options, data);
  console.log("untagged 1 tasks");
}
