import { COMMANDS } from "./commands/index.mjs";

/** One entry for each command: the usage line and a one line summary. Every command needs an entry. */
export const HELP = {
  add: { usage: "add --title T [--due YYYY-MM-DD]", summary: "create a task" },
  list: { usage: "list", summary: "print the open tasks, one line each" },
  show: { usage: "show <id>", summary: "print one task" },
  edit: { usage: "edit <id> [--title T] [--due YYYY-MM-DD]", summary: "change a task" },
  done: { usage: "done <id>", summary: "mark a task as finished, and add a new task when it repeats" },
  reopen: { usage: "reopen <id>", summary: "mark a finished task as open again" },
  copy: { usage: "copy <id> [--due YYYY-MM-DD]", summary: "add a new open task from a finished one" },
  snooze: { usage: "snooze <id> [--days N]", summary: "move the due date of a task later" },
  repeat: { usage: "repeat <id> [--every DAYS] [--off]", summary: "make a task repeat every DAYS days, or stop it repeating" },
  remove: { usage: "remove <id>", summary: "delete a task" },
  tag: { usage: "tag <id> <tag>", summary: "add a tag to a task" },
  untag: { usage: "untag <id> <tag>", summary: "remove a tag from a task" },
  history: { usage: "history", summary: "print the finished tasks, oldest first" },
  stats: { usage: "stats", summary: "print how many tasks are open, done and overdue" },
  export: { usage: "export --file F", summary: "write every task to a JSON file" },
  help: { usage: "help [command]", summary: "show this text" },
};

/**
 * Prints the command list, or the usage of one command when a name is given.
 * @param args - the parsed arguments
 */
export function help(args) {
  const name = args.positional[0];
  if (name && HELP[name]) {
    console.log(`usage: todo ${HELP[name].usage}\n${HELP[name].summary}`);
    return;
  }
  console.log("commands:");
  for (const command of Object.keys(COMMANDS)) console.log(`  ${command.padEnd(8)} ${HELP[command]?.summary || ""}`);
}
