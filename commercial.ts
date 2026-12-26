import { costBuild, type CostRow } from './costing.ts';

export type Comparable = {
  /** Total EUR cents excluding VAT, normalized to the same delivery scope. */
  netCents: number | null;
  quantity: number;
  form: 'assembled' | 'kit' | 'parts' | 'unknown';
  variant: string;
  source: string | null;
  /** Exact is the same delivered variant; alternatives need human judgement. */
  match: 'exact' | 'alternative' | 'unknown';
  /** Even a documented listing may require stock or freight confirmation. */
  uncertainty: string;
};

// Planning only, not a publication gate or an automatic price change. Compare
// like-for-like quantity and scope; a kit price is not an assembled sale price.
export function commercialPreflight({ quantity, rows, marginBps, comparable = null, currency = 'EUR' }: {
  quantity: number;
  rows: readonly CostRow[];
  marginBps: number;
  comparable?: Comparable | null;
  currency?: 'EUR';
}) {
  if (!Number.isInteger(marginBps)) throw Error('Enter a required gross margin in basis points.');
  const ledger = costBuild({ quantity, rows, marginBps, currency });
  // Use the existing accounting buckets, not guessed product types or row names.
  // Some legacy ledgers include print occupation in materials, so this is not
  // necessarily purchased parts alone.
  const knownLandedPartsCents = ledger.rows.reduce((sum, row) =>
    ['materials', 'inbound'].includes(row.cost) ? sum + (row.batchCents ?? 0) : sum, 0);
  const knownOtherCostsCents = ledger.subtotal - knownLandedPartsCents;
  const missingEvidence = ledger.rows.filter(row => !row.source).map(row => row.id);
  if (comparable && typeof comparable === 'object' && 'currency' in comparable && comparable.currency !== 'EUR')
    throw Error('Comparable price must be normalized to EUR.');
  if (comparable && (
    !Number.isSafeInteger(comparable.quantity) || comparable.quantity < 1 ||
    (comparable.netCents !== null && (!Number.isSafeInteger(comparable.netCents) || comparable.netCents <= 0)) ||
    !['assembled', 'kit', 'parts', 'unknown'].includes(comparable.form) ||
    !['exact', 'alternative', 'unknown'].includes(comparable.match) ||
    typeof comparable.variant !== 'string' || !comparable.variant.trim() ||
    (comparable.source !== null && (typeof comparable.source !== 'string' || !comparable.source.trim())) ||
    typeof comparable.uncertainty !== 'string' || !comparable.uncertainty.trim()
  )) throw Error('Invalid comparable; document variant, price basis, source and uncertainty.');

  const usable = comparable && comparable.netCents !== null && comparable.source &&
    comparable.quantity === quantity && comparable.form === 'assembled' && comparable.match !== 'unknown';
  // Floor the maximum cost compatible with required margin. Amount is a batch
  // ceiling, never rounded per component and never expressed as implicit VAT/FX.
  const targetCostCents = usable ?
    Number(BigInt(comparable.netCents!) * BigInt(10_000 - marginBps) / 10_000n) : null;
  const reduction = (cost: number) => targetCostCents === null ? null : Math.max(0, cost - targetCostCents);
  const knownPartsReductionCents = reduction(knownLandedPartsCents);
  const knownTotalReductionCents = reduction(ledger.subtotal);
  const warning = !usable ? 'no-comparable-assembled-price' :
    knownPartsReductionCents! > 0 ? 'known-landed-parts-exceed-margin-budget' :
    knownTotalReductionCents! > 0 ? 'known-total-exceeds-margin-budget' :
    ledger.total === null || missingEvidence.length ? 'incomplete-cost-evidence' : 'modeled-cost-within-budget';
  return {
    quantity, marginBps, comparable,
    knownLandedPartsCents, knownOtherCostsCents, knownCostCents: ledger.subtotal,
    breakEvenCents: ledger.total, requiredSaleCents: ledger.price,
    targetCostCents, knownPartsReductionCents, knownTotalReductionCents,
    unknownRows: ledger.unknownRows, missingEvidence,
    warning,
    note: 'Planning only. Landed parts are the ledger materials and inbound buckets; may include fabrication usage. Alternative or niche products may justify a higher sale price.',
  };
}
