import { readPackage } from "../lib/config.mjs";
import { STEPS } from "./steps/index.mjs";

/**
 * Runs the release steps in order and stops at the first one that throws.
 * @param options - { root, runTests(root) -> Promise<boolean>, publish(url, pkg) -> Promise, dryRun }
 */
export async function release(options) {
  const ctx = { ...options, pkg: readPackage(options.root) };
  for (const step of STEPS) await step.run(ctx);
}
