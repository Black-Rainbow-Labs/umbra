import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("the generated files exist", () => {
  for (const file of ["src/generated/client.mjs", "src/generated/client.d.ts", "docs/api.md"]) {
    assert.ok(fs.existsSync(new URL(`../${file}`, import.meta.url)), file);
  }
});
