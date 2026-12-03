import { findTask, readData, writeData } from "../store.mjs";
import { parseWholeDays } from "../dates.mjs";
import { setting } from "../config.mjs";
import { UsageError } from "../errors.mjs";

/**
 * Makes a task repeat, or stops it repeating: `repeat <id> [--every DAYS] [--off]`. DAYS defaults to the repeatDays setting.
 * @param args - the parsed arguments
 */
export function repeat(args) {
  if (args.positional.length === 0) throw new UsageError("repeat needs an id");
  const days = args.options.every === undefined ? setting("repeatDays") : parseWholeDays(args.options.every, "--every");
  const data = readData(args.options);
  const task = findTask(data, args.positional[0]);
  if (args.flags.has("off")) delete task.repeat;
  else task.repeat = days;
  writeData(args.options, data);
  console.log(`${args.flags.has("off") ? "stopped" : "repeating"} 1 tasks`);
}
