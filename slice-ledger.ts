import { createHash } from 'node:crypto';
import { costBuild, costPrecision, costUnits, type CostRow } from './costing.ts';

// Offline authoring only. The reviewer supplies the exact source/profile/result
// identities and explicit print-row allocation. This is not a slicer, BOM
// matcher, physical qualification, quote approval or database migration.
type Ledger = Parameters<typeof costBuild>[0];
export type SliceResult = {
  part: string;
  sourceSha256: string;
  profileSha256: string;
  gcodeSha256: string;
  milligrams: number;
  seconds: number;
};
type SlicePin = Pick<SliceResult, 'part' | 'sourceSha256' | 'profileSha256'> & { resultSha256: string };
type Material = { centsPerKg: number; wasteBps: number };
type Allocation = {
  row: string;
  parts: readonly string[];
  mode: 'flat' | 'usage';
  material?: Material;
  centsPerHour?: number;
};
export type SlicePlan = {
  ledgerSha256: string;
  /** Omit for one-unit evidence; specify the exact whole batch size otherwise. */
  batchQuantity?: number;
  parts: readonly SlicePin[];
  rows: readonly Allocation[];
};

export const planningHash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const sliceResultHash = (r: SliceResult) =>
  planningHash([r.part, r.sourceSha256, r.profileSha256, r.gcodeSha256, r.milligrams, r.seconds]);
const isHash = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const integer = (n: bigint) => {
  const value = Number(n);
  if (!Number.isSafeInteger(value) || value <= 0) throw Error('Invalid slice allocation.');
  return value;
};

export function applySlicePlan<T extends Ledger>(
  ledger: T,
  plan: SlicePlan,
  results: readonly SliceResult[],
): Omit<T, 'rows'> & { rows: CostRow[] } {
  costBuild(ledger); // Use the existing ledger boundary, including duplicate IDs.
  if (planningHash(ledger) !== plan.ledgerSha256) throw Error('Stale planning ledger.');
  const quantity = plan.batchQuantity;
  const batch = quantity !== undefined;
  if (quantity !== undefined && (!positive(quantity) || quantity !== ledger.quantity))
    throw Error('Slice batch quantity differs from reviewed ledger.');
  const verified = new Map<string, SliceResult>();
  const expected = new Map(plan.parts.map((p) => [p.part, p]));
  if (!expected.size || expected.size !== plan.parts.length || results.length !== expected.size)
    throw Error('Slice coverage differs from reviewed parts.');
  for (const r of results) {
    const pin = expected.get(r.part);
    if (
      !pin ||
      !r.part.trim() ||
      verified.has(r.part) ||
      !isHash(r.sourceSha256) ||
      !isHash(r.profileSha256) ||
      !isHash(r.gcodeSha256) ||
      r.sourceSha256 !== pin.sourceSha256 ||
      r.profileSha256 !== pin.profileSha256 ||
      sliceResultHash(r) !== pin.resultSha256 ||
      !positive(r.milligrams) ||
      !positive(r.seconds)
    )
      throw Error('Slice source, profile, result or usage differs from review.');
    verified.set(r.part, r);
  }
  const allocations = new Map(plan.rows.map((r) => [r.row, r]));
  if (!allocations.size || allocations.size !== plan.rows.length)
    throw Error('Duplicate or absent print-row allocation.');
  const materialSeen = new Set<string>();
  const timeSeen = new Set<string>();
  const evidence = planningHash(plan);
  let applied = 0;
  const rows = ledger.rows.map((row) => {
    const a = allocations.get(row.id);
    if (!a) return row;
    applied++;
    const material = a.material;
    const time = a.centsPerHour;
    const materialRate = material === undefined ? 0n : costUnits(material.centsPerKg, 'rate');
    const timeRate = time === undefined ? 0n : costUnits(time, 'rate');
    if (
      row.basis !== (batch ? 'batch' : 'unit') ||
      !row.source ||
      row.rateCents === null ||
      row.amount === null ||
      (!['materials', 'labor'].includes(row.cost) &&
        !(row.cost === 'setup' && material === undefined && time !== undefined)) ||
      !a.parts.length ||
      (material === undefined && time === undefined) ||
      (a.mode !== 'flat' && a.mode !== 'usage') ||
      (a.mode === 'usage' && material !== undefined && time !== undefined) ||
      (material !== undefined &&
        (row.cost !== 'materials' ||
          materialRate <= 0n ||
          !Number.isSafeInteger(material.wasteBps) ||
          material.wasteBps < 0 ||
          material.wasteBps > 10_000)) ||
      (time !== undefined && timeRate <= 0n)
    )
      throw Error('Invalid reviewed print row.');
    let mg = 0n,
      seconds = 0n;
    for (const part of a.parts) {
      const r = verified.get(part);
      if (
        !r ||
        (material !== undefined && materialSeen.has(part)) ||
        (time !== undefined && timeSeen.has(part))
      )
        throw Error('Missing or double-counted print scope.');
      if (material !== undefined) {
        materialSeen.add(part);
        mg += BigInt(r.milligrams);
      }
      if (time !== undefined) {
        timeSeen.add(part);
        seconds += BigInt(r.seconds);
      }
    }
    const source = `${row.source} Offline slicer planning evidence ${evidence}; physical qualification pending.`;
    const reviewed = quantity === undefined ? row : { ...row, batchQuantity: quantity };
    const wasteMg = material === undefined ? 0n : mg * BigInt(10_000 + material.wasteBps);
    if (a.mode === 'usage') {
      // Current ledger rate is authoritative; separate usage rows cannot change it.
      const rate = material?.centsPerKg ?? time;
      if (row.rateCents !== rate) throw Error('Reviewed usage rate differs from existing ledger.');
      return material !== undefined
        ? {
            ...reviewed,
            name: 'Print material (milligrams)',
            amount: integer(ceil(wasteMg, 10_000n)),
            rateQuantity: 1_000_000,
            source,
          }
        : {
            ...reviewed,
            name: 'Print occupancy (seconds)',
            amount: integer(seconds),
            rateQuantity: 3600,
            source,
          };
    }
    // Historical bundled print expenses retain their conservative
    // per-line cent ceiling, never split into duplicate material/time rows.
    if (row.amount !== 1 || (row.rateQuantity ?? 1) !== 1)
      throw Error('Flat print allocation requires an existing unit expense.');
    const m = wasteMg * materialRate;
    const t = seconds * timeRate;
    const materialDenominator = 1_000_000n * 10_000n; // mg/kg and basis points
    const secondsPerHour = 3600n;
    const cents = ceil(
      m * secondsPerHour + t * materialDenominator,
      materialDenominator * secondsPerHour * costPrecision,
    );
    return { ...reviewed, rateCents: integer(cents), source };
  });
  if (
    applied !== allocations.size ||
    materialSeen.size !== expected.size ||
    timeSeen.size !== expected.size
  )
    throw Error('Unallocated print material, occupancy or row.');
  const result = { ...ledger, rows };
  costBuild(result);
  return result;
}
