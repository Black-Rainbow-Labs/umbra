// Prints the --version line for the server named in release.json. Usage: node packages/cli/src/bin.mjs
import fs from "node:fs";
import { versionLine } from "./index.js";

const release = JSON.parse(fs.readFileSync(new URL("../../../release.json", import.meta.url), "utf8"));
console.log(versionLine(release.serverVersion));
