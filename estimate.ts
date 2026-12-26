import {
  scope,
  instantPlanning,
  measurements,
  pricingSchema,
  manualMessage,
  rangeMessage,
  isSupply,
} from './scope.ts';
import { rates } from './pricing.ts';
import { costBuild } from './costing.ts';
export { rates };

// Strings from the form and untrusted machine requests share this runtime validation boundary.
export type PricingInput = Partial<Record<keyof typeof pricingSchema.properties, unknown>>;
const numeric = (value: unknown) =>
  (typeof value === 'number' ||
    (typeof value === 'string' && /^(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))) &&
  Number.isFinite(Number(value));
const cents = (n: number) => Math.round(n * 100);
const nonEmpty = (value: unknown) => value != null && String(value).trim() !== '';

export function validate(input: PricingInput = {}) {
  const errors: Partial<Record<keyof PricingInput, string>> = {};
  for (const key of ['quantity', 'steps', 'parts'] as const) {
    const value = Number(input[key]);
    const rule = pricingSchema.properties[key];
    const { minimum } = rule;
    const maximum = 'maximum' in rule ? rule.maximum : undefined;
    if (
      !numeric(input[key]) ||
      !Number.isSafeInteger(value) ||
      value < minimum ||
      (maximum != null && value > maximum)
    ) {
      errors[key] =
        key === 'quantity'
          ? rangeMessage
          : `Enter ${minimum}–${maximum} ${key === 'parts' ? 'part types' : 'assembly operations'} per unit.`;
    }
  }
  for (const key of measurements) {
    const raw = input[key];
    if (raw === undefined || raw === '') continue;
    if (!numeric(raw) || Number(raw) <= 0) errors[key] = 'Enter a positive value or leave it blank.';
  }
  const choices = input.sourcing;
  if (
    !Array.isArray(choices) ||
    !choices.length ||
    new Set(choices).size !== choices.length ||
    choices.some((key) => !isSupply(key))
  ) {
    errors.sourcing = 'Choose at least one parts supply option.';
  } else if (nonEmpty(input.budget)) {
    const amount = Number(input.budget);
    if (!choices.includes('source')) errors.budget = 'An allowance only applies when we source parts.';
    else if (
      !numeric(input.budget) ||
      amount < 0 ||
      amount > scope.maxBudget ||
      Math.abs(amount * 100 - cents(amount)) > 1e-7
    ) {
      errors.budget = `Enter €0–€${scope.maxBudget.toLocaleString('en-IE')} per unit, to the nearest cent.`;
    }
  }
  if (input.civilian !== true) errors.civilian = 'Confirm civilian commercial use.';
  return errors;
}

export function needsReview(input: PricingInput) {
  return (
    Number(input.quantity) > instantPlanning.quantity ||
    measurements.some(
      (key) =>
        numeric(input[key]) &&
        Number(input[key]) > (key === 'weightKg' ? instantPlanning.weightKg : instantPlanning.edgeCm),
    )
  );
}

export function calculate(input: PricingInput) {
  const errors = validate(input);
  if (Object.keys(errors).length) throw new RangeError(Object.values(errors)[0]);
  if (needsReview(input)) throw new RangeError(manualMessage);
  const quantity = Number(input.quantity),
    steps = Number(input.steps),
    parts = Number(input.parts);
  const sourced = Array.isArray(input.sourcing) && input.sourcing.includes('source');
  const hasBudget = sourced && nonEmpty(input.budget);
  const setup = cents(
    rates.setupBase + rates.setupPerStep * steps + (sourced ? rates.sourcingSetup : 0),
  );
  const handlingMinutes =
    rates.handlingMinutes + Math.min(parts, rates.handlingTypeCap) * rates.minutesPerType;
  const labor = cents(
    (steps * rates.minutesPerStep * rates.laborHourly + handlingMinutes * rates.handlingHourly) / 60,
  );
  const budget = hasBudget ? cents(Number(input.budget)) : 0;
  // Preserve the published planning rate's per-unit rounding and output.
  const ledger = costBuild({ quantity, rows: [
    { id: 'setup', name: 'Setup', cost: 'setup', basis: 'batch', amount: 1, rateCents: setup },
    { id: 'labor', name: 'Assembly and handling', cost: 'labor', basis: 'unit', amount: 1, rateCents: labor },
    { id: 'parts', name: 'Parts allowance', cost: 'materials', basis: 'unit', amount: 1, rateCents: budget },
  ] });
  return {
    quantity,
    steps,
    parts,
    setup,
    labor,
    budget,
    hasBudget,
    sourced,
    handlingMinutes,
    total: ledger.subtotal,
  };
}

// Allowlist for a future opt-in review. Never pass a file, filename, note or user identity.
export function derivedReviewInputs(result: ReturnType<typeof calculate>) {
  const { quantity, steps, parts, setup, labor, budget, hasBudget, sourced, total } = result;
  return { quantity, steps, parts, setup, labor, budget, hasBudget, sourced, total };
}
