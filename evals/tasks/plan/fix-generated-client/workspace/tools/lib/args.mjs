import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Reads the command line flags into { spec, outDir, check }. The generated files are written
 * under outDir with the same relative paths they have in the repository.
 * @param argv - the arguments after the script name
 */
export function parseArgs(argv) {
  const options = { spec: path.join(ROOT, "api/spec.json"), outDir: ROOT, check: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") options.check = true;
    else if (argv[i] === "--spec") options.spec = path.resolve(argv[++i]);
    else if (argv[i] === "--out-dir") options.outDir = path.resolve(argv[++i]);
  }
  return options;
}
