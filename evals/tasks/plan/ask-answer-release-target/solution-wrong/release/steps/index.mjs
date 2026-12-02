import { publishStep } from "./publish.mjs";
import { announceStep } from "./announce.mjs";
import { tagStep } from "./tag.mjs";
import { testsStep } from "./tests.mjs";

/** The release steps in the order they run. A new step is imported here, listed in this array and in docs/STEPS.md. */
export const STEPS = [testsStep, publishStep, tagStep, announceStep];
