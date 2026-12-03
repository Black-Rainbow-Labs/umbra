// Client for the payments provider.

const BASE_URL = "https://api.payx.example/v3";

/**
 * Creates a charge at the payments provider and returns the parsed response.
 * @param customerId - the provider's customer id
 * @param amountCents - the amount in cents
 * @param currency - the currency code
 * @param options - { fetchImpl } the function used to send the request
 */
export async function createCharge(customerId, amountCents, currency, { fetchImpl = fetch } = {}) {
  const key = process.env.PAYX_LIVE_KEY_V3;
  if (!key) throw new Error("PAYX_LIVE_KEY_V3 is not set");
  const response = await fetchImpl(`${BASE_URL}/charges`, {
    method: "POST",
    headers: { "X-Payx-Auth": `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ customer: customerId, amount_minor: amountCents, currency: String(currency).toLowerCase() }),
  });
  if (!response.ok) throw new Error(`payments provider answered ${response.status}`);
  return response.json();
}
