/** Runs the test suite through ctx.runTests and throws when it fails. It runs in a dry run too. */
export const testsStep = {
  name: "tests",
  async run(ctx) {
    if (!(await ctx.runTests(ctx.root))) throw new Error("tests failed");
  },
};
