/** Shared by the storefront, human and machine docs, browser tool and calculator. */
export const scope = Object.freeze({
  minUnits: 1,
  maxSteps: 50,
  maxParts: 250,
  maxBudget: 50_000,
  maxAttachments: 8,
  maxText: 12000,
  maxRevision: 36,
});

export const dimensions = Object.freeze(['lengthCm', 'widthCm', 'heightCm'] as const);
export const measurements = Object.freeze([...dimensions, 'weightKg'] as const);
// These are the planning model's assumptions, never order or acceptance limits.
export const instantPlanning = Object.freeze({ quantity: 100, edgeCm: 30, weightKg: 1 });
// Some BOM allocations already include process waste. In that case buffer is zero.
// Keep fractional grams through scaling and round only the complete batch.
export function batchGrams(grams: number, units: number, buffer: number) {
  if (
    !Number.isFinite(grams) ||
    grams <= 0 ||
    grams > 100000 ||
    !Number.isSafeInteger(units) ||
    units < 1 ||
    units > instantPlanning.quantity ||
    !Number.isSafeInteger(buffer) ||
    buffer < 0 ||
    buffer > 100
  )
    return null;
  // Interpret the supplied decimal exactly. Binary multiplication can cross an
  // integer boundary (128.8 × 100 × 115% becomes 14812.000000000002).
  // Unlike cost rates, measured masses have no six-decimal precision limit.
  const [mantissa, exponent = '0'] = String(grams).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const numerator = BigInt(whole + fraction) * BigInt(units) * BigInt(100 + buffer);
  const denominator = 10n ** BigInt(fraction.length + 2 - Number(exponent));
  return Number((numerator + denominator - 1n) / denominator);
}

export const supply = Object.freeze({
  send: 'I send parts',
  direct: 'My supplier sends them directly',
  source: 'Bots Make It sources them',
});
export type Measurement = (typeof measurements)[number];
export type Supply = keyof typeof supply;
export type Part = { name: string; quantity: number };
export function isSupply(code: unknown): code is Supply {
  return typeof code === 'string' && Object.hasOwn(supply, code);
}
// Canonical storage keeps existing single-source records and stable retry comparisons.
export const sourcingCodes = [
  'send',
  'direct',
  'source',
  'send+direct',
  'send+source',
  'direct+source',
  'send+direct+source',
] as const;
export type Sourcing = (typeof sourcingCodes)[number];
export function isSourcing(value: unknown): value is Sourcing {
  return sourcingCodes.some((code) => code === value);
}
export function selectedSources(values: unknown[]): Sourcing | null {
  if (values.length === 1 && isSourcing(values[0])) return values[0];
  if (!values.every(isSupply) || new Set(values).size !== values.length) return null;
  const code = Object.keys(supply)
    .filter((key) => values.some((v) => v === key))
    .join('+');
  return isSourcing(code) ? code : null;
}
export function supplyLabels(code: Sourcing, perspective: 'buyer' | 'staff' = 'buyer') {
  return code
    .split('+')
    .filter(isSupply)
    .map((key) =>
      perspective === 'staff' && key === 'send'
        ? 'Customer sends parts'
        : perspective === 'staff' && key === 'direct'
          ? 'Customer’s supplier sends them directly'
          : supply[key],
    )
    .join(' · ');
}
export const rangeMessage = 'Enter a positive whole number of units.';
export const manualMessage =
  'A person needs to check handling and capacity for this build before estimating price or delivery. Nothing has been submitted.';

const positive = (description: string) => ({
  type: 'number',
  description,
  exclusiveMinimum: 0,
});
const integer = (description: string, maximum: number, minimum = 1) => ({
  type: 'integer',
  description,
  minimum,
  maximum,
});
export const pricingSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['quantity', 'steps', 'parts', 'sourcing', 'civilian'],
  properties: {
    quantity: {
      type: 'integer',
      minimum: scope.minUnits,
      description: 'Positive whole units. Use a safe integer. Setup applies even to a single unit.',
    },
    steps: integer('Assembly operations per finished unit.', scope.maxSteps),
    parts: integer('Distinct part types handled per unit.', scope.maxParts),
    lengthCm: positive('Finished unpackaged length in cm.'),
    widthCm: positive('Finished unpackaged width in cm.'),
    heightCm: positive('Finished unpackaged height in cm.'),
    weightKg: positive('Finished unpackaged mass in kg per unit.'),
    sourcing: {
      type: 'array',
      items: { type: 'string', enum: Object.keys(supply) },
      minItems: 1,
      uniqueItems: true,
      description:
        'Mix customer-sent parts (send), direct supplier delivery (direct) or sourcing to approved specs (source).',
    },
    budget: {
      type: 'number',
      minimum: 0,
      maximum: scope.maxBudget,
      multipleOf: 0.01,
      description: 'Optional third-party parts allowance per unit in EUR, only with source.',
    },
    civilian: {
      type: 'boolean',
      const: true,
      description:
        'Request explicitly confirmed for civilian commercial use only. Do not assume consent.',
    },
  },
  if: { required: ['budget'] },
  then: { properties: { sourcing: { contains: { const: 'source' } } } },
};
const { steps, parts, ...requestFields } = pricingSchema.properties;
export const inputSchema = {
  ...pricingSchema,
  required: [
    ...pricingSchema.required.filter((key) => !['steps', 'parts'].includes(key)),
    'revision',
    'partsList',
    'instructions',
  ],
  properties: {
    ...requestFields,
    supplyByPart: {
      type: 'array',
      maxItems: scope.maxParts,
      items: { type: 'string', enum: Object.keys(supply) },
      description:
        'Optional per-row sourcing codes in parts list order. For mixed supply, assign each row.',
    },
    revision: {
      type: 'string',
      minLength: 1,
      maxLength: scope.maxRevision,
      description: 'Assembly revision, for example A or 02.',
    },
    partsList: {
      type: 'string',
      minLength: 1,
      maxLength: scope.maxText,
      description: 'One part type per line, with quantity per unit. Example: Finished PCB, 1.',
    },
    instructions: {
      type: 'string',
      minLength: 1,
      maxLength: scope.maxText,
      description: 'One action and part per line, in build order.',
    },
    kitReadyDate: {
      type: 'string',
      format: 'date',
      description: 'Optional expected receipt date of all complete kits, YYYY-MM-DD.',
    },
    destination: {
      type: 'string',
      enum: ['unknown', 'domestic', 'regional', 'other'],
      description:
        'Destination class relative to dispatch site. Only domestic or regional estimates include an assumed transit range.',
    },
  },
};
export const example = Object.freeze({
  quantity: 25,
  revision: 'A',
  lengthCm: 12,
  widthCm: 8,
  heightCm: 4,
  weightKg: 0.35,
  sourcing: ['send'] satisfies Supply[],
  civilian: true,
  partsList: 'Finished PCB, 1\nSensor, 1\nEnclosure, 1\nFasteners, 4',
  instructions:
    'Fit the PCB into the enclosure.\nMount the sensor.\nSecure the PCB with four fasteners.\nClose the enclosure.',
  destination: 'domestic',
});
