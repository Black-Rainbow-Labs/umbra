// A minimal event bus.

const handlers = new Map();

/**
 * Registers a handler for an event name.
 * @param {string} name - the event name
 * @param {(payload: object) => void} handler - called with the payload on every emit
 * @returns {void}
 */
export function on(name, handler) {
  if (!handlers.has(name)) handlers.set(name, []);
  handlers.get(name).push(handler);
}

/**
 * Calls every handler registered for the event name.
 * @param {string} name - the event name
 * @param {object} payload - the data passed to the handlers
 * @returns {void}
 */
export function emit(name, payload) {
  for (const handler of handlers.get(name) || []) handler(payload);
}

/**
 * Removes every handler, used by tests.
 * @returns {void}
 */
export function resetEvents() {
  handlers.clear();
}
