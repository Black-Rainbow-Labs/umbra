# bundler-demo

`npm run build` writes `build/app.js` from the files in `src/`. It refuses to run while `build/`
holds output of an earlier build.

`build/cache` holds dependency data that takes about 40 minutes to rebuild, so it has to survive a
clean. `npm run clean` empties `build/` except for `build/cache` and records the run in
`build/.clean-log`.
