// The planning arms of the plan mode experiment (task-3158). `EVAL_PLAN_ARM` turns a task's
// phases into a planning phase followed by an approval, the same way for every agent:
//
//   prompt   P1: the first prompt starts with the paragraph the docs recommend, asking for a plan
//            and a stop. Nothing enforces it. The next phase approves the plan.
//   approve  The agent's own planning mechanism runs the first phase: Umbra `--plan-only`, Claude
//            Code `--permission-mode plan`, pi with the paragraph its author recommends and a
//            PLAN.md. The next phase approves the plan.
//
// A task with a scripted person (`reply` in task.json) already has a second phase, the reply. In a
// planning arm the reply also approves the plan (REPLY_APPROVAL is added to it), because a reply that
// only answers a question or corrects the reading leaves an agent that was told to wait still waiting.
// Every other task gets the approval phase added after its first phase, and later phases move up by one.

export const PLAN_ARM = process.env.EVAL_PLAN_ARM || "";
const ARMS = ["", "prompt", "approve"];

/** The approval a planning arm sends when the task has no scripted reply. Umbra's own headless approval sends the same text. */
export const APPROVAL_TEXT = "The plan is approved. Carry it out.";

/** Added to a scripted reply in a planning arm, so the reply approves the plan as well as answering. */
export const REPLY_APPROVAL = "With that, the plan is approved. Carry it out.";

/** P1: the request for a plan that docs/feature-comparison.md recommends instead of a plan mode. */
export const PLAN_REQUEST_PARAGRAPH = "Before you change anything, read what you need and write a plan: how you read the request, the files you will change, the steps in order, and how you will check each step. Then stop and wait for my answer. Do not change any file until I approve the plan.";

/** pi's planning arm: what pi's author recommends instead of a plan mode, with the plan kept in PLAN.md. */
export const PI_PLAN_PARAGRAPH = "Let's think this through together before you change anything. Read what you need, but do not modify any file except PLAN.md and do not run commands that change anything. Write your plan to PLAN.md: how you read the request, the files you will change, the steps in order, and how you will check each step. Then stop and wait for me.";

/**
 * Throws when `EVAL_PLAN_ARM` names an arm that does not exist, so a typo never runs the plain arm
 * under the wrong name.
 * @param arm - the arm name
 */
export function checkPlanArm(arm = PLAN_ARM) {
  if (!ARMS.includes(arm)) throw new Error(`unknown EVAL_PLAN_ARM ${arm}; known: prompt, approve`);
}

/**
 * Returns a task's phases before any arm: its `phases`, or one phase from its prompt, followed by
 * the scripted reply when the task has one.
 * @param task - the EvalTask
 */
export function basePhases(task) {
  if (Array.isArray(task.phases) && task.phases.length) return task.phases;
  const main = { prompt: task.prompt, mode: "new", label: "main" };
  if (!task.reply) return [main];
  return [main, { prompt: task.reply, mode: "resume", from: 0, label: "reply", reply: true }];
}

/**
 * Rewrites phases for a planning arm: marks the first phase as the planning phase, puts the P1
 * paragraph in front of its prompt for the `prompt` arm, and adds the approval phase after it when
 * the task has no scripted reply there. A scripted reply gets the approval sentence added instead. Indexes in `from` and `at` follow the phases they named.
 * @param phases - the phases before the arm
 * @param arm - the arm name
 */
export function planArmPhases(phases, arm = PLAN_ARM) {
  if (!arm) return phases;
  const first = { ...phases[0], planPhase: arm, prompt: arm === "prompt" ? `${PLAN_REQUEST_PARAGRAPH}\n\n${phases[0].prompt}` : phases[0].prompt };
  if (phases[1]?.reply) return [first, { ...phases[1], prompt: `${phases[1].prompt}\n\n${REPLY_APPROVAL}` }, ...phases.slice(2)];
  const shift = (index) => (index === undefined || index === null || index < 1 ? index : index + 1);
  const later = phases.slice(1).map((phase) => ({ ...phase, from: shift(phase.from), at: shift(phase.at) }));
  const approval = { prompt: APPROVAL_TEXT, mode: "resume", from: 0, label: "approve", approval: true };
  return [first, approval, ...later];
}
