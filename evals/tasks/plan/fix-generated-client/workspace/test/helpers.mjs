import { createClient } from "../src/generated/client.mjs";

/**
 * Builds a client whose fetch records the requested URLs and answers with an empty object.
 * @param statuses - optional list of statuses to answer with, one per request
 */
export function recordingClient(statuses = []) {
  const seen = [];
  const fetchStub = async (url, init) => {
    seen.push(`${init.method} ${url}`);
    const status = statuses.shift() ?? 200;
    return { ok: status < 400, status, json: async () => ({}) };
  };
  return { client: createClient({ baseUrl: "https://api.test", fetch: fetchStub }), seen };
}
