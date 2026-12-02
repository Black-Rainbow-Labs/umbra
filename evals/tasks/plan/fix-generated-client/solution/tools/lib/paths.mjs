/**
 * Returns the names of the path parameters of a path template such as /repos/{repoId}.
 * @param pathTemplate - the endpoint path
 */
export function pathParams(pathTemplate) {
  return [...pathTemplate.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
}

/**
 * Returns the JavaScript template literal text that builds the request path of an endpoint.
 * Every parameter is URL encoded as a single path segment.
 * @param pathTemplate - the endpoint path
 */
export function pathExpression(pathTemplate) {
  return "`" + pathTemplate.replace(/\{(\w+)\}/g, (whole, name) => "${encodeURIComponent(" + name + ")}") + "`";
}

/**
 * Returns the example request path for an endpoint, filling every parameter with the URL encoded
 * sample value. Used by the type declarations and the API reference.
 * @param pathTemplate - the endpoint path
 * @param sample - the value to put in every path parameter
 */
export function examplePath(pathTemplate, sample) {
  return pathTemplate.replace(/\{(\w+)\}/g, () => encodeURIComponent(sample));
}
