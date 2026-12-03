import { findTask, readData } from "../store.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Prints every field of one task, one `name value` line each.
 * @param args - the parsed arguments
 */
export function show(args) {
  if (args.positional.length === 0) throw new UsageError("show needs an id");
  const task = findTask(readData(args.options), args.positional[0]);
  for (const [name, value] of Object.entries(task)) console.log(`${name} ${Array.isArray(value) ? value.join(",") : value}`);
}
