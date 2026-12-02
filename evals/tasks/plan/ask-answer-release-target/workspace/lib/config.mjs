import fs from "node:fs";
import path from "node:path";

/**
 * Reads package.json from the project root and returns { name, version }.
 * @param root - the project root folder
 */
export function readPackage(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  return { name: pkg.name, version: pkg.version };
}

/**
 * Reads registries.json from the project root: an object from registry name to URL.
 * @param root - the project root folder
 */
export function readRegistries(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "registries.json"), "utf8"));
}
