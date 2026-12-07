import { sum } from './util.js';
import { roundHalfUp } from './round.js';
import { readFileSync } from 'node:fs';

export const TAX_RATE = 0.07;
export const MAX_DISCOUNT = 50;

/**
 * Applies a percentage discount to a price in cents.
 * @param {number} cents - the price
 * @param {number} percent - the discount percent
 * @returns {number} the discounted price
 */
export function applyDiscount(cents, percent) {
    return cents - cents * percent / 100;
}

/**
 * Returns the total for one order line.
 * @param {number} unitCents - the unit price
 * @param {number} qty - the quantity
 * @returns {number} the line total
 */
export function lineTotal(unitCents, qty) {
    return unitCents * qty;
}

/**
 * Formats cents as a price text.
 * @param {number} cents - the amount
 * @returns {string} the text
 */
export function formatPrice(cents) {
    const dollars = (cents / 100).toFixed(2);
    return '$' + dollars;
}

/**
 * Returns the order total including tax.
 * @param {Array<{unitCents: number, qty: number}>} lines - the order lines
 * @returns {number} the total in cents
 */
export function orderTotal(lines) {
    const subtotal = sum(lines.map((line) => lineTotal(line.unitCents, line.qty)));
    return roundHalfUp(subtotal * (1 + TAX_RATE));
}
