// The events part of the scheduler.
import { state } from "./state.mjs";


/**
 * Subscribes a function to an event name.
 * @param name - event name such as job:start
 * @param fn - listener called with the event payload
 */
export function on(name, fn) {
  if (!state.listeners.has(name)) state.listeners.set(name, []);
  state.listeners.get(name).push(fn);
  return () => off(name, fn);
}


/**
 * Removes a listener added with on.
 * @param name - event name
 * @param fn - the same function passed to on
 */
export function off(name, fn) {
  const list = state.listeners.get(name) || [];
  const index = list.indexOf(fn);
  if (index >= 0) list.splice(index, 1);
}


/**
 * Subscribes a function that runs once and then removes itself.
 * @param name - event name
 * @param fn - listener
 */
export function once(name, fn) {
  const remove = on(name, (payload) => {
    remove();
    fn(payload);
  });
  return remove;
}


/**
 * Calls every listener of an event with a payload; a listener that throws does not stop the others.
 * @param name - event name
 * @param payload - value handed to the listeners
 */
export function emit(name, payload) {
  for (const fn of [...(state.listeners.get(name) || [])]) {
    try {
      fn(payload);
    } catch (error) {
      // a listener that throws must not stop the other listeners
    }
  }
}


/** Returns how many listeners an event has. */
export function listenerCount(name) {
  return (state.listeners.get(name) || []).length;
}
