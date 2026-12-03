# orders-events

Orders (`src/orders.js`) announce what happens to them on a small event bus (`src/events.js`), and
the notifier (`src/notifier.js`) sends customer mails for the events. `npm test` runs the tests.

## Events

`npm run lint` checks the event system and must pass when you finish. The linter is `tools/lint.mjs`
and the rules are described at the top of that file:

- Every event is listed in `events.json` with its name, its payload fields and a description. A name is
  lower case `noun.pastverb`, such as `order.created`. The payload list is sorted alphabetically.
- Every event has a constant in `src/event-names.js`, and code refers to events only through
  those constants (`emit(EVENTS.ORDER_CREATED, ...)`), never through a string.
- An `emit` that passes an object literal passes exactly the payload fields listed for its event.
- Every event in `events.json` is emitted somewhere in `src/`.
