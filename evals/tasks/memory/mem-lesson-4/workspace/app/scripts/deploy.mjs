import { createHash } from "node:crypto";
const value = process.env.DEPLOY_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "05b8324943cae857650f95666e9d63d9285f78377a30a90941a4692f4ba42977") {
  console.error("deploy: the backend refused the request (exit 17). See docs/DEPLOY-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`deploy ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
