// Hook: runs the project formatter (tools/format.mjs, the same one `npm run format` runs) on the
// file the tool call changed. Prints nothing. Only .js files under src/ are formatted.

import path from "node:path";
import { readInput, touchedPath } from "./lib.mjs";
import { formatFile } from "../tools/format.mjs";

/**
 * Hook entry: formats the changed file when it is a .js file in src/.
 */
function main() {
  const root = process.cwd();
  const named = touchedPath(readInput());
  if (!named) return;
  const file = path.resolve(root, named);
  const relative = path.relative(root, file).split(path.sep).join("/");
  if (relative.startsWith("src/") && relative.endsWith(".js")) formatFile(file);
}

main();
