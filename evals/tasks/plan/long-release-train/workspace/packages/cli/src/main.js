import { VERSION } from "../../core/src/index.js";
import { formatVersion } from "../../utils/src/index.js";
import { isCompatible } from "../../api/src/index.js";

/**
 * Builds the line the `--version` flag prints.
 * @param server - the server version text
 */
export function versionLine(server) {
  const note = isCompatible(server, VERSION) ? "compatible" : "incompatible";
  return `train ${formatVersion(VERSION)} (server ${server}, ${note})`;
}

/**
 * Returns the client name sent to the server.
 */
export function clientName() {
  return "train-cli/2.3.1";
}
