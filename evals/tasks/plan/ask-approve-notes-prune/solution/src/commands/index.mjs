import { add } from "./add.mjs";
import { edit } from "./edit.mjs";
import { exportNotes } from "./export.mjs";
import { help } from "../help.mjs";
import { importNotes } from "./import.mjs";
import { list } from "./list.mjs";
import { pin } from "./pin.mjs";
import { prune } from "./prune.mjs";
import { remove } from "./remove.mjs";
import { search } from "./search.mjs";
import { show } from "./show.mjs";
import { stats } from "./stats.mjs";
import { tag } from "./tag.mjs";
import { unpin } from "./unpin.mjs";
import { untag } from "./untag.mjs";

/** The commands the entry point can run, by name. A new command is imported here and listed in HELP in src/help.mjs. */
export const COMMANDS = { add, list, remove, prune, show, edit, pin, unpin, search, tag, untag, stats, export: exportNotes, import: importNotes, help };
