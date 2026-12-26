// A single deterministic cost ledger. The caller interprets evidence into a
// bill of materials, operations and other costs. No product classification or
// probabilistic inference happens here. Rates are EUR cents, never implicit FX.
export const costLabels = {
  setup: 'Setup',
  materials: 'Materials',
  sourcing: 'Sourcing and procurement',
  inbound: 'Inbound freight',
  labor: 'Assembly labor',
  qa: 'Quality checks',
  rework: 'Rework',
  packing: 'Packing',
  shipping: 'Outbound shipping',
  referral: 'Referral cost',
  payment: 'Payment fees',
};
export const costKeys = Object.keys(costLabels) as (keyof typeof costLabels)[];
export type Costs = Record<keyof typeof costLabels, number | null>;

export type CostRow = {
  id: string;
  name: string;
  cost: keyof Costs;
  basis: 'unit' | 'batch';
  /** Exact reviewed batch size for a quantity-dependent pack, tier or grouped operation. */
  batchQuantity?: number;
  /** Number of priced units or measured usage (minutes, grams, etc.). */
  amount: number | null;
  /** EUR cents; null means the rate has not been established. */
  rateCents: number | null;
  /** The quantity covered by the rate, e.g. 60 minutes or 1000 grams. */
  rateQuantity?: number;
  /** Dated evidence or an explicit planning assumption, null if unknown. */
  source?: string | null;
};

// Convert decimals with at most six fractional places to exact integers.
// This handles fractional material consumption and sub-cent component prices
// without word-sized multiplication overflow or binary-float rounding drift.
const precision = 1_000_000n;
function scaled(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)
    throw Error('Invalid ' + label + '.');
  if (Number.isSafeInteger(value)) return BigInt(value) * precision;
  const match = String(value).match(/^(\d+)\.(\d{1,6})$/);
  if (!match) throw Error('Use up to six decimal places for ' + label + '.');
  return BigInt(match[1]) * precision + BigInt(match[2].padEnd(6, '0'));
}
// Reuse the same decimal boundary in offline authoring adapters.
export { precision as costPrecision, scaled as costUnits };
// Exact half-up rounding for nonnegative integers and a positive divisor.
// Callers retain their own bounds and unknown-value checks.
export function roundCostRatio(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}
function safeInteger(n: bigint) {
  const amount = Number(n);
  if (!Number.isSafeInteger(amount) || amount < 0) throw Error('Batch cost is too large.');
  return amount;
}

// Offline purchase planning only: exact same-SKU demand in the same units as
// the indivisible order multiple and documented minimum. No stock, tier or supplier inference.
export function purchasePacks({
  perUnit, quantity, packSize, minimum = 0,
}: {
  perUnit: number;
  quantity: number;
  packSize: number;
  minimum?: number;
}) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error('Invalid build quantity.');
  const required = scaled(perUnit, 'required quantity') * BigInt(quantity);
  const pack = scaled(packSize, 'pack quantity');
  if (!pack) throw Error('Pack quantity must be positive.');
  const moq = scaled(minimum, 'minimum order quantity');
  const order = required === 0n ? 0n : required > moq ? required : moq;
  const count = (order + pack - 1n) / pack;
  const purchased = count * pack;
  // Convert the exact decimal string, not a potentially rounded large scaled
  // integer. Refuse values which cannot round-trip under the existing policy.
  const units = (n: bigint) => {
    const value = Number(`${n / precision}.${String(n % precision).padStart(6, '0')}`);
    if (scaled(value, 'purchase quantity') !== n)
      throw Error('Purchase quantity is not exactly representable.');
    return value;
  };
  return {
    required: units(required),
    packs: safeInteger(count),
    purchased: units(purchased),
    surplus: units(purchased - required),
  };
}

// Gross margin is profit divided by price. Round up once for the whole job.
export function suggestedPrice(cost: number | null, marginBps: number | null) {
  if (marginBps === null) return null;
  if (!Number.isInteger(marginBps) || marginBps < 0 || marginBps >= 10_000)
    throw Error('Enter a margin from 0 to 99.99%.');
  if (cost === null) return null;
  if (!Number.isSafeInteger(cost) || cost < 0) throw Error('Invalid cost.');
  const share = BigInt(10_000 - marginBps);
  return safeInteger((BigInt(cost) * 10_000n + share - 1n) / share);
}

// Missing values never contribute zero to a complete total.
export function summarizeCosts(lines: Costs) {
  let subtotal = 0;
  const unknown: string[] = [];
  for (const key of costKeys) {
    const amount = lines[key];
    if (amount === null) {
      unknown.push(costLabels[key]);
      continue;
    }
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(subtotal + amount))
      throw Error('Invalid amount.');
    subtotal += amount;
  }
  return { subtotal, total: unknown.length ? null : subtotal, unknown };
}

export function costBuild({
  quantity,
  rows,
  marginBps = null,
  currency = 'EUR',
}: {
  quantity: number;
  rows: readonly CostRow[];
  marginBps?: number | null;
  currency?: 'EUR';
}) {
  if (currency !== 'EUR') throw Error('Cost rates must be normalized to EUR.');
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error('Invalid build quantity.');
  if (!Array.isArray(rows) || !rows.length || rows.length > 10_000) throw Error('Invalid cost rows.');
  // Categories are accounting buckets, not product types. Empty buckets are
  // zero; reviewers must explicitly add a null-priced line for any known
  // missing expense. The result is not approval or a released quote.
  const lines = Object.fromEntries(costKeys.map((key) => [key, 0])) as Costs;
  const ids = new Set<string>();
  const detail = rows.map((row: CostRow) => {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !row.id.trim() ||
      ids.has(row.id) ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      !Object.hasOwn(costLabels, row.cost) ||
      !['unit', 'batch'].includes(row.basis)
    )
      throw Error('Invalid cost row.');
    ids.add(row.id);
    if (row.batchQuantity !== undefined &&
        (row.basis !== 'batch' || !Number.isSafeInteger(row.batchQuantity) || row.batchQuantity !== quantity))
      throw Error('Reviewed batch quantity differs. Rebuild quantity-dependent cost row ' + row.id + '.');
    if ('currency' in row && row.currency !== 'EUR')
      throw Error('Cost rates must be normalized to EUR.');
    if (
      row.source !== undefined &&
      row.source !== null &&
      (typeof row.source !== 'string' || !row.source.trim())
    )
      throw Error('Invalid cost source.');
    const amount = row.amount === null ? null : scaled(row.amount, 'quantity');
    const rateQuantity = scaled(row.rateQuantity === undefined ? 1 : row.rateQuantity, 'rate quantity');
    if (!rateQuantity) throw Error('Rate quantity must be positive.');
    const denominator = precision * rateQuantity;
    // Round exactly once per extended batch line, not per component or minute.
    const rate = row.rateCents === null ? null : scaled(row.rateCents, 'rate');
    const batchCents =
      amount === null
        ? null
        : rate === null
          ? amount === 0n
            ? 0
            : null
          : safeInteger(
              roundCostRatio(amount * rate * BigInt(row.basis === 'unit' ? quantity : 1), denominator),
            );
    const existing = lines[row.cost];
    lines[row.cost] =
      existing === null || batchCents === null
        ? null
        : safeInteger(BigInt(existing) + BigInt(batchCents));
    return { ...row, batchCents };
  });
  const unknownRows = detail.filter((row) => row.batchCents === null).map((row) => row.id);
  const subtotal = safeInteger(detail.reduce((n, row) => n + BigInt(row.batchCents ?? 0), 0n));
  const total = unknownRows.length ? null : subtotal;
  return {
    quantity,
    rows: detail,
    lines,
    subtotal,
    total,
    unknownRows,
    price: suggestedPrice(total, marginBps),
  };
}
