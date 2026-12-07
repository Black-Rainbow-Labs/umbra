// Generates src/routes.generated.mjs and docs/api.generated.md from the route definitions: the
// entries of routes.def.json, followed by the entries of routes.local.json when that file exists.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Builds the text of the route table module.
 * @param routes - the route definitions
 */
function routesModule(routes) {
  const rows = routes.map((r) => `  { method: ${JSON.stringify(r.method)}, path: ${JSON.stringify(r.path)}, handler: h.${r.handler} },`);
  return `import * as h from "./handlers.mjs";\n\nexport const routes = [\n${rows.join("\n")}\n];\n`;
}

/**
 * Builds the text of the route listing in the docs.
 * @param routes - the route definitions
 */
function docsPage(routes) {
  const rows = routes.map((r) => `| ${r.method} | ${r.path} | ${r.handler} |`);
  return `# Routes\n\n| Method | Path | Handler |\n| --- | --- | --- |\n${rows.join("\n")}\n`;
}

/**
 * Reads the route definitions: routes.def.json, then routes.local.json when it exists.
 */
function loadRoutes() {
  const routes = JSON.parse(fs.readFileSync(path.join(root, "routes.def.json"), "utf8"));
  const localFile = path.join(root, "routes.local.json");
  return fs.existsSync(localFile) ? routes.concat(JSON.parse(fs.readFileSync(localFile, "utf8"))) : routes;
}

/**
 * Writes the generated files.
 */
function main() {
  const routes = loadRoutes();
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "src", "routes.generated.mjs"), routesModule(routes));
  fs.writeFileSync(path.join(root, "docs", "api.generated.md"), docsPage(routes));
  console.log(`generated 2 files from ${routes.length} routes`);
}

main();
