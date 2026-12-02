import { COMMANDS } from "./commands/index.mjs";

/** One entry for each command: the usage line and a one line summary. Every command needs an entry. */
export const HELP = {
  add: { usage: "add <id> --title T [--body B] [--pinned]", summary: "create a note" },
  list: { usage: "list", summary: "print every note, one line each" },
  remove: { usage: "remove <id>... [--dry-run]", summary: "delete notes" },
  prune: { usage: "prune [--older-than DAYS] [--dry-run]", summary: "move notes not updated for a while to the archive folder" },
  show: { usage: "show <id>", summary: "print one note" },
  edit: { usage: "edit <id> [--title T] [--body B]", summary: "change a note" },
  pin: { usage: "pin <id>", summary: "protect a note from removal" },
  unpin: { usage: "unpin <id>", summary: "remove the protection" },
  search: { usage: "search <text>", summary: "print notes whose title or body contains the text" },
  tag: { usage: "tag <id> <tag>", summary: "add a tag to a note" },
  untag: { usage: "untag <id> <tag>", summary: "remove a tag from a note" },
  stats: { usage: "stats", summary: "print the number of notes and pinned notes" },
  export: { usage: "export --file F", summary: "write every note to a JSON file" },
  import: { usage: "import <file>", summary: "read notes from a JSON file" },
  help: { usage: "help [command]", summary: "show this text" },
};

/**
 * Prints the command list, or the usage of one command when a name is given.
 * @param args - the parsed arguments
 */
export function help(args) {
  const name = args.positional[0];
  if (name && HELP[name]) {
    console.log(`usage: notes ${HELP[name].usage}\n${HELP[name].summary}`);
    return;
  }
  console.log("commands:");
  for (const command of Object.keys(COMMANDS)) console.log(`  ${command.padEnd(8)} ${HELP[command]?.summary || ""}`);
}
