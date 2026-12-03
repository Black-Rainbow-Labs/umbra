import { findTask, readData, writeData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Adds a tag to a task: `tag <id> <tag>`.
 * @param args - the parsed arguments
 */
export function tag(args) {
  if (args.positional.length < 2) throw new UsageError("tag needs an id and a tag");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  if (!task.tags.includes(args.positional[1])) task.tags.push(args.positional[1]);
  writeData(args.options, data);
  console.log("tagged 1 tasks");
}
