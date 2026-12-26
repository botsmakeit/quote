import { currency, includingVat } from './calculator.ts';
import { costBuild, type CostRow } from './costing.ts';

// Public one-unit planning context only. Never infer the tax treatment of a shipment.
export const marketplacePricing = {
  currency,
  country: 'Belgium',
  vatPercent: 21,
} as const;

export function marketPriceCents(subtotalCents: number) {
  return includingVat(subtotalCents, marketplacePricing.vatPercent * 100);
}

// A catalog card is a one-unit Belgian VAT-inclusive planning estimate,
// excluding outbound freight (quoted separately). Never issue a catalog
// price for a missing quantity, rate or evidence/explicit assumption.
export function estimateForCatalog({ rows, marginBps, quantity = 1, currency = 'EUR' }: {
  rows: readonly CostRow[];
  marginBps: number;
  quantity?: 1;
  currency?: 'EUR';
}) {
  if (quantity !== 1) throw Error('Catalog pricing covers exactly one unit.');
  if (!Number.isInteger(marginBps)) throw Error('Enter a catalog margin in basis points.');
  if (!Array.isArray(rows) || rows.some((row) => row.cost === 'shipping'))
    throw Error('Quote outbound freight separately from the catalog unit price.');
  const missingSources = rows.filter((row) => !row.source?.trim()).map((row) => row.id);
  const ledger = costBuild({ quantity: 1, rows, marginBps, currency });
  const netCents = missingSources.length ? null : ledger.price;
  const cents = netCents === null ? null : marketPriceCents(netCents);
  return { ...ledger, price: netCents, missingSources, netCents, cents, vatCents: cents === null || netCents === null ? null : cents - netCents };
}

// A released price already includes its approved taxes. Charge freight once per batch.
export function batchTotal(price: { unitCents: number; freightCents: number }, quantity: number) {
  const { unitCents, freightCents } = price;
  const total = unitCents * quantity + freightCents;
  return [unitCents, quantity, freightCents, total].every(Number.isSafeInteger) &&
    unitCents > 0 &&
    quantity > 0 &&
    freightCents >= 0
    ? total
    : null;
}

// Planning assumptions only. Prices are in EUR, rounded to cents per unit.
export const rates = Object.freeze({
  laborHourly: 48,
  handlingHourly: 36,
  sourcingSetup: 18,
  setupBase: 70,
  setupPerStep: 4,
  minutesPerStep: 0.85,
  handlingMinutes: 0.6,
  minutesPerType: 0.16,
  handlingTypeCap: 80,
});
