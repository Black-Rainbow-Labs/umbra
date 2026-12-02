import { appendLog } from "../../lib/log.mjs";

/** Records the version tag. It is the last step that changes the log, so a release that failed earlier leaves no tag. */
export const tagStep = {
  name: "tag",
  async run(ctx) {
    const tag = `v${ctx.pkg.version}`;
    if (ctx.dryRun) return console.log(`would tag ${tag}`);
    appendLog(ctx.root, { step: "tag", version: ctx.pkg.version, target: tag });
  },
};
