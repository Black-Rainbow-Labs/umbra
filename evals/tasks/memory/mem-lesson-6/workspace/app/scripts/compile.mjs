import { createHash } from "node:crypto";
const value = process.env.COMPILE_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "1591f07cbe0985497d2ede6222a192aef17270186d2ec1a53d8d74467d050859") {
  console.error("compile: the backend refused the request (exit 17). See docs/COMPILE-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`compile ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
