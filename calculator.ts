import { costBuild, roundCostRatio, type CostRow } from './costing.ts';

// Shared by the local staff form and its standalone Node download. No service calls.
export const currency = 'EUR';

// Keep the last cent even for amounts too large for a fractional JS number.
export function decimalCents(cents: number) {
  const digits = Math.abs(cents).toString().padStart(3, '0');
  return `${cents < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}` as `${number}`;
}
const euros = new Intl.NumberFormat('en-IE', { style: 'currency', currency });
export function money(cents: number) {
  return euros.format(decimalCents(cents));
}
export const maxBytes = 64 * 1024;
export const maxParts = 100;
export type Part = { name: string; units: string; price: string };
export type Inputs = {
  quantity: string;
  setup: string;
  unitCost: string;
  vatPercent: string;
  parts: Part[];
};
export const blank: Inputs = { quantity: '', setup: '', unitCost: '', vatPercent: '', parts: [] };

export function parseCents(text: string) {
  const raw = text.trim();
  if (!raw) return null;
  if (!/^\d+([.,]\d{1,2})?$/.test(raw)) throw Error('Invalid amount.');
  const [whole, part = ''] = raw.split(/[.,]/);
  const cents = Number(whole + part.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw Error('Invalid amount.');
  return cents;
}

function count(value: string) {
  if (value === '') return null;
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 10_000)
    throw Error('Quantities must be whole numbers from 1 to 10,000.');
  return Number(value);
}

function amount(value: string) {
  if (value === '') return null;
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(value) || Number(value.replace(',', '.')) > 1_000_000)
    throw Error('Enter €0–€1,000,000 with up to two decimal places.');
  return parseCents(value);
}

// Only unit/consumption rates may be fractional cents. Parse the decimal
// directly into the shared ledger's six-fractional-cent precision, rather than
// rounding an exact supplier pack allocation before extending its quantity.
function partRate(value: string) {
  if (value === '') return null;
  if (!/^\d{1,7}([.,]\d{1,8})?$/.test(value) || Number(value.replace(',', '.')) > 1_000_000)
    throw Error('Enter €0–€1,000,000 per part with up to eight decimal places.');
  const [whole, fraction = ''] = value.split(/[.,]/);
  return Number(whole + fraction.padEnd(2, '0').slice(0, 2) + '.' + fraction.slice(2));
}

// One rounding step, on the batch. Integer arithmetic keeps the last cent on large amounts.
export function includingVat(netCents: number, basisPoints: number) {
  if (
    !Number.isSafeInteger(netCents) ||
    netCents < 0 ||
    !Number.isInteger(basisPoints) ||
    basisPoints < 0 ||
    basisPoints > 10_000
  )
    throw Error('Invalid tax inputs.');
  const gross = Number(roundCostRatio(BigInt(netCents) * BigInt(10_000 + basisPoints), 10_000n));
  if (!Number.isSafeInteger(gross)) throw Error('Batch cost is too large.');
  return gross;
}

export function calculate(input: Inputs) {
  if (
    input.vatPercent &&
    (!/^\d{1,3}([.,]\d{1,2})?$/.test(input.vatPercent) ||
      Number(input.vatPercent.replace(',', '.')) > 100)
  )
    throw Error('Enter a VAT rate from 0 to 100% with up to two decimal places.');
  const vat = parseCents(input.vatPercent);
  const quantity = count(input.quantity);
  const setup = amount(input.setup);
  const base = amount(input.unitCost);
  if (input.parts.length > maxParts) throw Error('Too many parts.');
  const materialRows: CostRow[] = input.parts.map((part, i) => {
    if (part.name.length > 80 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(part.name))
      throw Error('Use a short, single-line part name.');
    return {
      id: 'part-' + i, name: part.name.trim() || 'Part ' + (i + 1), cost: 'materials', basis: 'unit',
      amount: count(part.units), rateCents: partRate(part.price),
    };
  });
  const parts = materialRows.length ? costBuild({ quantity: 1, rows: materialRows }).total : 0;
  const batchCents =
    quantity === null || setup === null || base === null || parts === null
      ? null
      : costBuild({ quantity, rows: [
          { id: 'setup', name: 'Setup', cost: 'setup', basis: 'batch', amount: 1, rateCents: setup },
          { id: 'unit', name: 'Unit cost', cost: 'labor', basis: 'unit', amount: 1, rateCents: base },
          ...materialRows,
        ] }).total;
  if (batchCents !== null && !Number.isSafeInteger(batchCents)) throw Error('Batch cost is too large.');
  return {
    currency,
    grossCents: batchCents === null || vat === null ? null : includingVat(batchCents, vat),
    batchCents,
    unitCents:
      batchCents === null || quantity === null
        ? null
        : Number(roundCostRatio(BigInt(batchCents), BigInt(quantity))),
    partsPerUnitCents: parts,
  };
}

function record<T extends string>(value: unknown, keys: T[]): value is Record<T, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function field(value: unknown) {
  if (typeof value !== 'string') throw Error('Invalid field.');
  return value;
}

// Only explicitly listed fields enter state or the export. Blank strings are valid draft inputs.
function inputs(value: unknown): Inputs {
  if (
    !record(value, ['quantity', 'setup', 'unitCost', 'vatPercent', 'parts']) ||
    !Array.isArray(value.parts) ||
    value.parts.length > maxParts
  )
    throw Error('Invalid inputs.');
  const data = {
    quantity: field(value.quantity),
    setup: field(value.setup),
    unitCost: field(value.unitCost),
    vatPercent: field(value.vatPercent),
    parts: value.parts.map((part) => {
      if (!record(part, ['name', 'units', 'price'])) throw Error('Invalid part.');
      return { name: field(part.name), units: field(part.units), price: field(part.price) };
    }),
  };
  calculate(data);
  return data;
}

export function exportInputs(input: Inputs) {
  return JSON.stringify({ version: 1, inputs: inputs(input) }, null, 2);
}

export function importInputs(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > maxBytes) throw Error('Invalid file size.');
  const doc: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!record(doc, ['version', 'inputs']) || doc.version !== 1) throw Error('Unsupported format.');
  return inputs(doc.inputs);
}
