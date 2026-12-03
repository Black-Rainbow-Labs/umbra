import { add } from "./add.mjs";
import { copy } from "./copy.mjs";
import { done } from "./done.mjs";
import { edit } from "./edit.mjs";
import { exportTasks } from "./export.mjs";
import { help } from "../help.mjs";
import { history } from "./history.mjs";
import { list } from "./list.mjs";
import { remove } from "./remove.mjs";
import { repeat } from "./repeat.mjs";
import { reopen } from "./reopen.mjs";
import { show } from "./show.mjs";
import { snooze } from "./snooze.mjs";
import { stats } from "./stats.mjs";
import { tag } from "./tag.mjs";
import { untag } from "./untag.mjs";

/** The commands the entry point can run, by name. A new command is imported here and listed in HELP in src/help.mjs. */
export const COMMANDS = { add, list, show, edit, done, reopen, copy, snooze, remove, repeat, tag, untag, history, stats, export: exportTasks, help };
