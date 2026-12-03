// A small URL router.

/**
 * Makes an empty route tree node.
 * @returns {object} the node
 */
function makeNode() {
  return { statics: new Map(), param: null, wildcard: null, handlers: new Map() };
}

/**
 * Adds a route to the tree below root and returns nothing; throws on name conflicts and duplicates.
 * @param {object} root - the root node
 * @param {string} method - upper case method
 * @param {string} pattern - the route pattern
 * @param {Function} handler - the route handler
 * @returns {void}
 */
function insert(root, method, pattern, handler) {
  let node = root;
  const segments = pattern.split("/").filter(Boolean);
  segments.forEach((segment, index) => {
    if (segment.startsWith("*")) {
      if (index !== segments.length - 1) throw new Error("wildcard must be the last segment");
      node.wildcard = node.wildcard || { name: segment.slice(1), node: makeNode() };
      node = node.wildcard.node;
    } else if (segment.startsWith(":")) {
      if (node.param && node.param.name !== segment.slice(1)) throw new Error("conflicting parameter name");
      node.param = node.param || { name: segment.slice(1), node: makeNode() };
      node = node.param.node;
    } else {
      if (!node.statics.has(segment)) node.statics.set(segment, makeNode());
      node = node.statics.get(segment);
    }
  });
  if (node.handlers.has(method)) throw new Error("duplicate route");
  node.handlers.set(method, handler);
}

/**
 * Yields every route node that matches the segments, in order of preference.
 * @param {object} node - the node reached so far
 * @param {string[]} segments - the path segments
 * @param {number} index - the next segment to match
 * @param {object} params - the captured values so far
 * @returns {Generator<{node: object, params: object}>} the matches
 */
function* candidates(node, segments, index, params) {
  if (index === segments.length) { yield { node, params }; return; }
  const segment = segments[index];
  if (node.statics.has(segment)) yield* candidates(node.statics.get(segment), segments, index + 1, params);
  if (node.param) yield* candidates(node.param.node, segments, index + 1, { ...params, [node.param.name]: segment });
  if (node.wildcard) yield { node: node.wildcard.node, params: { ...params, [node.wildcard.name]: segments.slice(index).join("/") } };
}

/**
 * Splits a request path into segments, dropping the query string and empty segments.
 * @param {string} path - the request path
 * @returns {string[]} the raw segments
 */
function splitPath(path) {
  const cut = path.indexOf("?");
  return (cut >= 0 ? path.slice(0, cut) : path).split("/").filter(Boolean);
}

/**
 * Decodes every captured value, or returns null when one is not valid percent encoding.
 * @param {object} params - raw captured values
 * @returns {object|null} decoded values
 */
function decodeParams(params) {
  try {
    return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, decodeURIComponent(value)]));
  } catch {
    return null;
  }
}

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
 * root path "/", and captured values are decoded with decodeURIComponent. At each segment a
 * plain match is tried before a ":name" match, and a ":name" match before a "*name" match, going
 * back to the next choice when the first one leads to no route for the method.
 * @returns {{add: Function, match: Function}} the router
 */
export function createRouter() {
  const root = makeNode();
  return {
    add(method, pattern, handler) { insert(root, String(method).toUpperCase(), pattern, handler); },
    match(method, path) {
      const verb = String(method).toUpperCase();
      const allow = new Set();
      for (const { node, params } of candidates(root, splitPath(path), 0, {})) {
        if (node.handlers.has(verb)) {
          const decoded = decodeParams(params);
          return decoded ? { handler: node.handlers.get(verb), params: decoded } : { status: 400 };
        }
        for (const name of node.handlers.keys()) allow.add(name);
      }
      return allow.size ? { status: 405, allow: [...allow].sort() } : { status: 404 };
    },
  };
}
