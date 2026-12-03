// Generates generated/routes.mjs, generated/openapi.json and generated/.stamp.json from routes.def.json.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Builds the text of the route table module.
 * @param routes - the route definitions
 */
function routesModule(routes) {
  const rows = routes.map((r) => `  { method: ${JSON.stringify(r.method)}, path: ${JSON.stringify(r.path)}, handler: h.${r.handler} },`);
  return `import * as h from "../src/handlers.mjs";\n\nexport const routes = [\n${rows.join("\n")}\n];\n`;
}

/**
 * Builds the text of the OpenAPI summary.
 * @param routes - the route definitions
 */
function openApiDocument(routes) {
  const paths = {};
  for (const r of routes) (paths[r.path] ||= {})[r.method.toLowerCase()] = { operationId: r.handler };
  return `${JSON.stringify({ openapi: "3.0.0", paths }, null, 2)}\n`;
}

/**
 * Writes the generated files and the stamp that records their hashes.
 */
function main() {
  const routes = JSON.parse(fs.readFileSync(path.join(root, "routes.def.json"), "utf8"));
  const files = { "routes.mjs": routesModule(routes), "openapi.json": openApiDocument(routes) };
  const stamp = {};
  fs.mkdirSync(path.join(root, "generated"), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, "generated", name), text);
    stamp[name] = crypto.createHash("sha256").update(text).digest("hex");
  }
  fs.writeFileSync(path.join(root, "generated", ".stamp.json"), `${JSON.stringify(stamp, null, 2)}\n`);
  console.log(`generated ${Object.keys(files).length} files from ${routes.length} routes`);
}

main();
