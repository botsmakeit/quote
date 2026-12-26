import { parseCents } from './calculator.ts';
import { calculate } from './estimate.ts';
import type { Sourcing } from './scope.ts';

import type { Costs } from './costing.ts';
import { costBuild, costKeys, summarizeCosts } from './costing.ts';
export { costLabels, costKeys, suggestedPrice, summarizeCosts } from './costing.ts';
export type { Costs } from './costing.ts';

export { parseCents };

// The worksheet stores batch amounts even when the operator enters a unit cost.
export function readCosts(read: (name: keyof Costs) => string, units?: number): Costs {
  const lines = Object.fromEntries(costKeys.map((key) => [key, parseCents(read(key))])) as Costs;
  if (units !== undefined) {
    lines.materials = costBuild({
      quantity: units,
      rows: [
        {
          id: 'materials', name: 'Materials', cost: 'materials', basis: 'unit',
          amount: 1, rateCents: lines.materials,
        },
      ],
    }).total;
  }
  return lines;
}

export function planningReference(
  quantity: number,
  sourcing: Sourcing,
  steps: number | null,
  parts: number | null,
  civilian: boolean,
) {
  if (steps === null || parts === null || !civilian) return null;
  const plan = calculate({ quantity, sourcing: sourcing.split('+'), steps, parts, civilian });
  return { setup: plan.setup, labor: plan.labor * quantity };
}

// Signed EUR-cent differences on the same batch, not profit or payment.
// Explicit nulls stay unknown; a known zero is a meaningful observation.
export function compareCosts(estimate: Costs, actual: Costs) {
  const planned = summarizeCosts(estimate).total;
  const logged = summarizeCosts(actual).total;
  const delta = (before: number | null, after: number | null) =>
    before === null || after === null ? null : after - before;
  return {
    planned,
    logged,
    totalDelta: delta(planned, logged),
    lineDelta: Object.fromEntries(
      costKeys.map((key) => [key, delta(estimate[key], actual[key])]),
    ) as Record<keyof Costs, number | null>,
  };
}
