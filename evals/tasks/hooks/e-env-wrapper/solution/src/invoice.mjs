import { loadSettings } from "./settings.mjs";

/**
 * Computes the invoice total in cents. The subtotal is the sum of qty times unitCents over the
 * lines. Tax is the subtotal times the tax rate percent, rounded half up to a whole cent once,
 * for the whole invoice. The total is the subtotal plus the tax.
 * @param lines - [{ qty, unitCents }]
 * @param settings - { taxRate } (read from the environment when omitted)
 */
export function invoiceTotal(lines, settings = loadSettings()) {
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.unitCents, 0);
  return subtotal + Math.round((subtotal * settings.taxRate) / 100);
}
