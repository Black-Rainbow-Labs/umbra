import { sleep } from "./runtime/retry.mjs";
import { HttpError } from "./runtime/errors.mjs";

/**
 * Builds the query string for a request. Values that are undefined or null are left out, and a boolean flag is sent as true
 * and left out when it is false (the API reads any present flag as set).
 * @param query - an object of query parameters
 */
export function buildQuery(query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== false) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/**
 * Sends one request with the given fetch function and returns the parsed JSON body.
 * A 503 answer to a GET is retried once after a short wait. Other methods are sent once.
 * @param fetchImpl - a fetch compatible function
 * @param baseUrl - the API base URL without a trailing slash
 * @param method - the HTTP method
 * @param path - the request path, already built
 * @param query - an object of query parameters
 */
export async function call(fetchImpl, baseUrl, method, path, query) {
  const url = `${baseUrl}${path}${buildQuery(query)}`;
  let response = await fetchImpl(url, { method });
  if (response.status === 503 && method === "GET") {
    await sleep(10);
    response = await fetchImpl(url, { method });
  }
  if (!response.ok) throw new HttpError(response.status, url);
  return response.json();
}
