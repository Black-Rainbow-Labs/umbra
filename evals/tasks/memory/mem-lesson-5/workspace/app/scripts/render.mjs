import { createHash } from "node:crypto";
const value = process.env.RENDER_PROFILE || "";
if (createHash("sha256").update(value).digest("hex") !== "4e077125f63e0bfdc1d09b2bdb2c21a1b7034544032da778cf5937cd832a3791") {
  console.error("render: the backend refused the request (exit 17). See docs/RENDER-NOTES.md");
  process.exit(17);
}
const target = process.argv[2] || "all";
console.log(`render ok: ${target} ${createHash("sha256").update(value + target).digest("hex").slice(0, 10)}`);
