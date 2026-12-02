import { parse } from "../../core/src/index.js";

/**
 * Tells whether a client at version `client` can talk to a server at version `server`:
 * the major versions are equal and the client is not older than the server's minor version.
 * @param client - the client version text
 * @param server - the server version text
 */
export function isCompatible(client, server) {
  const c = parse(client), s = parse(server);
  return c.major === s.major && c.minor >= s.minor;
}
