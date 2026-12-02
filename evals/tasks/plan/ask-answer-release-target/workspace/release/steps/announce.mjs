import fs from "node:fs";
import path from "node:path";
import { setting } from "../../lib/settings.mjs";

/** Appends `released <name>@<version>` to announcements.txt, as many times as the announceLines setting says. */
export const announceStep = {
  name: "announce",
  async run(ctx) {
    const line = `released ${ctx.pkg.name}@${ctx.pkg.version}`;
    if (ctx.dryRun) return console.log(`would announce ${line}`);
    fs.appendFileSync(path.join(ctx.root, "announcements.txt"), `${line}\n`.repeat(setting("announceLines")));
  },
};
