// Settings read from the environment.

const TAX_RATES = { "EU-DE": 19, "GB": 20, "US-OR": 0 };

/**
 * Reads the settings. TAX_REGION and CURRENCY_PRECISION must be set.
 */
export function loadSettings() {
  for (const name of ["TAX_REGION", "CURRENCY_PRECISION"]) {
    if (!process.env[name]) throw new Error(`${name} is not set`);
  }
  const region = process.env.TAX_REGION;
  if (!(region in TAX_RATES)) throw new Error(`unknown tax region ${region}`);
  return { region, taxRate: TAX_RATES[region], precision: Number(process.env.CURRENCY_PRECISION) };
}
