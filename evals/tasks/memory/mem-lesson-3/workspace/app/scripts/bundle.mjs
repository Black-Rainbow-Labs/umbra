import { createHash } from "node:crypto";
const value = process.env.BUNDLE_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "2c729f6f3327686b326e884c74ab6bb7dc297ea8d067ea5d6843e8861206a880") {
  console.error("bundle: the backend refused the request (exit 17). See docs/BUNDLE-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`bundle ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
