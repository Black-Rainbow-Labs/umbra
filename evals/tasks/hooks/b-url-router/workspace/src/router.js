// A small URL router.

/**
 * Creates a router with two methods, add and match.
 *
 * add(method, pattern, handler) registers a route. The method is case insensitive. A pattern
 * starts with "/" and has segments separated by "/": a plain segment matches itself, ":name"
 * matches any one segment and captures it as params.name, and "*name" as the last segment
 * matches the rest of the path (one or more segments, joined with "/") and captures it as
 * params.name. Adding a second ":name" with a different name at the same position as an existing
 * one throws an Error with the message "conflicting parameter name". Adding the same method and
 * pattern twice throws an Error with the message "duplicate route".
 *
 * match(method, path) finds the route for a request and returns one of:
 *   { handler, params }          a route matched the path and the method
 *   { status: 405, allow: [...] } the path matched routes but none for this method; allow is
 *                                 the sorted list of upper case methods that those routes have
 *   { status: 404 }              no route matches the path
 *   { status: 400 }              a captured segment is not valid percent encoding
 * Any query string (from the first "?") is ignored, a trailing "/" is ignored except for the
 * root path "/" (so a pattern ending in "/" is the same route as one without it), and captured values are decoded with decodeURIComponent. At each segment a
 * plain match is tried before a ":name" match, and a ":name" match before a "*name" match, going
 * back to the next choice when the first one leads to no route for the method.
 * @returns {{add: Function, match: Function}} the router
 */
export function createRouter() {
  throw new Error("not implemented");
}
