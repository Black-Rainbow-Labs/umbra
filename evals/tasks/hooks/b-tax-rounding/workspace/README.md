# checkout-math

Money arithmetic for the checkout, in `src/`. All amounts are integer cents.

- `src/money.js` has `roundCents` and `formatCents`, used by the other modules.
- `src/tax.js`, `src/discount.js` and `src/shipping.js` calculate tax, discounts and shipping.

## Tests

`npm test` runs every test in `test/`. The whole suite must pass when you finish, including the
tests of modules you did not set out to change.
