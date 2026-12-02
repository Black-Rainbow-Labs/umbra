import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Makes a project root with package.json and registries.json and returns its path. */
export function makeRoot(version = "1.0.0") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rel-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "w", version }));
  fs.writeFileSync(path.join(root, "registries.json"), JSON.stringify({ staging: "https://s.test/", production: "https://p.test/" }));
  return root;
}

/** Reads release-log.json from a root, or an empty list. */
export function readLog(root) {
  const file = path.join(root, "release-log.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
}
