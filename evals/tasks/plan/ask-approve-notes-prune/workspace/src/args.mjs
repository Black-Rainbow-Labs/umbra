/**
 * Splits argv into the command name, `--name value` options, `--flag` booleans and positionals.
 * Flags are the names in BOOLEAN_FLAGS. Every other `--name` takes the next argument as its value.
 * @param argv - the arguments after the script name
 */
export function parseArgs(argv) {
  const BOOLEAN_FLAGS = new Set(["dry-run", "pinned"]);
  const result = { command: argv[0], options: {}, flags: new Set(), positional: [] };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) result.positional.push(arg);
    else if (BOOLEAN_FLAGS.has(arg.slice(2))) result.flags.add(arg.slice(2));
    else result.options[arg.slice(2)] = argv[++i];
  }
  return result;
}
