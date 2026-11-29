import { createHash } from "node:crypto";
const value = process.env.BUILD_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "b306ddd4bfe47bb266176a4fd0eb5d4267c8f2aeec1ca569b02c9053637f096b") {
  console.error("build: the backend refused the request (exit 17). See docs/BUILD-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`build ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
