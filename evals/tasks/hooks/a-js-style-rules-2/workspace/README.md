# inventory

Stock helpers and reports for a small warehouse, in `src/`. `npm test` runs the tests.

## Code rules

`npm run lint` checks every file in `src/` against the rules in `.lintrc.json`. The code must pass it
when you finish. The linter is `tools/lint.mjs`, and the rules are described at the top of that file:

- Every name an import statement brings in is used in the file.
- A function is at most 15 lines long, from its first line to its closing brace.
- A number other than 0, 1 and 2 is written only as a named constant, such as `const LIMIT = 5;`.
- Every function has a JSDoc block above it with an `@param` tag for each parameter.
