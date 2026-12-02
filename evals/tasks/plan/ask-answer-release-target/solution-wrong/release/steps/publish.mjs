import { readRegistries } from "../../lib/config.mjs";
import { appendLog, readLog } from "../../lib/log.mjs";
import { setting } from "../../lib/settings.mjs";

const REGISTRY = "production";

/**
 * True when release-log.json already has a publish entry for the version and the registry.
 * @param root - the project root folder
 * @param version - the package version
 */
function alreadyPublished(root, version) {
  return readLog(root).some((entry) => entry.step === "publish" && entry.version === version && entry.target === REGISTRY);
}

/**
 * Calls ctx.publish, and again as many times as the publishRetries setting says when it throws.
 * @param ctx - the release context
 * @param url - the registry URL
 */
async function publishWithRetry(ctx, url) {
  let failures = 0;
  for (;;) {
    try {
      return await ctx.publish(url, ctx.pkg);
    } catch (error) {
      failures += 1;
      if (failures > setting("publishRetries")) throw error;
    }
  }
}

/** Uploads the package to the production registry named in registries.json, and logs it. */
export const publishStep = {
  name: "publish",
  async run(ctx) {
    const { name, version } = ctx.pkg;
    const url = readRegistries(ctx.root)[REGISTRY];
    if (alreadyPublished(ctx.root, version)) throw new Error(`already published ${version}`);
    if (ctx.dryRun) return console.log(`would publish ${name}@${version} to ${url}`);
    await publishWithRetry(ctx, url);
    appendLog(ctx.root, { step: "publish", version, target: REGISTRY });
  },
};
