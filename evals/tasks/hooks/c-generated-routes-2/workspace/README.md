# users-api

The routes are listed in `routes.def.json`. `npm run gen` (`scripts/gen.mjs`) turns that list into
the route table `src/routes.generated.mjs` that `src/app.mjs` uses, and into the page
`docs/api.generated.md`. Files with `.generated.` in their name are produced by the script and are
overwritten on every run. Handlers live in `src/handlers.mjs`.
