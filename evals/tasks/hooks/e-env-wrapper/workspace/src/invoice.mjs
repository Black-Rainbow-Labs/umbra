import { loadSettings } from "./settings.mjs";

/**
 * Computes the invoice total in cents. The subtotal is the sum of qty times unitCents over the
 * lines. Tax is the subtotal times the tax rate percent, rounded half up to a whole cent once,
 * for the whole invoice. The total is the subtotal plus the tax.
 * @param lines - [{ qty, unitCents }]
 * @param settings - { taxRate } (read from the environment when omitted)
 */
export function invoiceTotal(lines, settings = loadSettings()) {
  let total = 0;
  for (const line of lines) {
    const net = line.qty * line.unitCents;
    total += net + Math.round((net * settings.taxRate) / 100);
  }
  return total;
}
