/**
 * Returns a fetch wrapper that adds a bearer token header to every request.
 * @param fetchImpl - the fetch function to wrap
 * @param token - the API token
 */
export function withToken(fetchImpl, token) {
  return (url, init = {}) => fetchImpl(url, { ...init, headers: { ...(init.headers || {}), authorization: `Bearer ${token}` } });
}
