// Dispatches a request to the handler of the first matching route in the generated table.

import { routes } from "../generated/routes.mjs";

/**
 * Matches a route path such as /users/:id against a request path and returns the parameters.
 * @param pattern - the route path
 * @param path - the request path
 */
function matchPath(pattern, path) {
  const want = pattern.split("/");
  const have = path.split("/");
  if (want.length !== have.length) return null;
  const params = {};
  for (let i = 0; i < want.length; i += 1) {
    if (want[i].startsWith(":")) params[want[i].slice(1)] = have[i];
    else if (want[i] !== have[i]) return null;
  }
  return params;
}

/**
 * Handles a request and returns { status, body }.
 * @param method - the HTTP method
 * @param path - the request path
 * @param body - the parsed request body
 */
export function handle(method, path, body) {
  for (const route of routes) {
    const params = route.method === method ? matchPath(route.path, path) : null;
    if (params) return route.handler({ params, body });
  }
  return { status: 404 };
}
