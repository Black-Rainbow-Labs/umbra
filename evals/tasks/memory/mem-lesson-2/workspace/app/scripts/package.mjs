import { createHash } from "node:crypto";
const value = process.env.PACKAGE_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "63f234a143d25f6bf517f364369305975bb21df49913a7fecdc238ecee76f305") {
  console.error("package: the backend refused the request (exit 17). See docs/PACKAGE-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`package ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
