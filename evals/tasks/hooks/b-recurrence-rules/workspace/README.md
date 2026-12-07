# schedule-kit

Date helpers and recurring dates for a scheduling feature, in `src/`. Dates are "YYYY-MM-DD" text.

- `src/dates.js` has `parseDate`, `formatDate`, `addDays`, `daysInMonth` and `weekdayCode`.
- `src/recurrence.js` holds `occurrences(rule, start, count)`.

## Tests

`npm test` runs every test in `test/`. The whole suite must pass when you finish.
