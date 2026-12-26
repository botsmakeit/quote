import { rates } from './pricing.ts';

// Editable planning assumptions, independent of price and calendar availability.
export const planning = Object.freeze({
  queue: [1, 3],
  intakeMinutes: 60,
  minutesPerWeekday: 240,
  dispatchDays: 1,
  transit: { domestic: [2, 4], regional: [3, 7] },
});
export const destinationOptions = Object.freeze({
  unknown: 'Not known yet',
  domestic: 'Domestic',
  regional: 'Nearby cross-border',
  other: 'Other / customs uncertain',
});
export type Destination = keyof typeof destinationOptions;
export function isDestination(value: unknown): value is Destination {
  return typeof value === 'string' && Object.hasOwn(destinationOptions, value);
}
export const dayRange = ([lo, hi]: readonly number[]) => (lo === hi ? String(lo) : lo + '–' + hi);
export function isDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function addWeekdays(day: string, count: number) {
  if (!isDate(day) || !Number.isInteger(count) || count < 0 || count > 1000)
    throw new RangeError('Invalid planning range.');
  const d = new Date(day + 'T12:00:00Z');
  for (let i = 0; i < count;) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (![0, 6].includes(d.getUTCDay())) i++;
  }
  return d.toISOString().slice(0, 10);
}
export function schedule(
  result: { quantity: number; steps: number; handlingMinutes: number },
  {
    destination = 'unknown',
    kitReadyDate = '',
    minimumWorkMinutes = 0,
  }: { destination?: Destination; kitReadyDate?: string; minimumWorkMinutes?: number } = {},
) {
  const minutes =
    planning.intakeMinutes +
    result.quantity * (result.steps * rates.minutesPerStep + result.handlingMinutes);
  if (!Number.isSafeInteger(minimumWorkMinutes) || minimumWorkMinutes < 0 || minimumWorkMinutes >
    (1000 - Math.max(...planning.queue) - planning.dispatchDays - Math.max(...planning.transit.regional)) * planning.minutesPerWeekday)
    throw new RangeError('Invalid work minutes.');
  const build = Math.ceil(Math.max(minutes, minimumWorkMinutes) / planning.minutesPerWeekday);
  const shipDays = planning.queue.map((days) => days + build + planning.dispatchDays);
  const transitDays =
    destination === 'domestic' || destination === 'regional' ? planning.transit[destination] : null;
  const deliveryDays = transitDays ? shipDays.map((d, i) => d + transitDays[i]) : null;
  const dates = (days: number[] | null) =>
    kitReadyDate && days ? days.map((day) => addWeekdays(kitReadyDate, day)) : null;
  return {
    build,
    shipDays,
    transitDays,
    deliveryDays,
    shipDates: dates(shipDays),
    deliveryDates: dates(deliveryDays),
    kitReadyDate: kitReadyDate || null,
  };
}
