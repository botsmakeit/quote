import { calculate, derivedReviewInputs, validate, needsReview } from './estimate.ts';
import {
  manualMessage,
  measurements,
  scope,
  type Measurement,
  isSupply,
  type Part,
  type Supply,
  type inputSchema,
} from './scope.ts';
import { isDestination, isDate, schedule, type Destination } from './schedule.ts';

// Form values, agent requests and partial drafts are all untrusted here.
export type BuildInput = Partial<Record<keyof typeof inputSchema.properties, unknown>>;
type TextFields = Record<'revision' | 'instructions' | 'partsList', string>;
type Split = Record<Supply, number>;
type Errors = Partial<Record<keyof BuildInput | 'steps' | 'parts', string>>;
export type Price = ReturnType<typeof derivedReviewInputs>;
export type Outcome = { errors: Errors } & (
  | {
      status: 'out_of_scope' | 'needs_information' | 'manual_review';
      clarification: string;
      unit?: Record<string, number>;
    }
  | {
      status: 'provisional';
      price: Price;
      timing: ReturnType<typeof schedule>;
      measurement: Record<string, number>;
      split: Split;
      destination: Destination;
      sourcing: Supply[];
    }
);
const quantityAndMeasurements = ['quantity', ...measurements] as const;

const actions =
  /\b(?:align|apply|assemble|attach|bind|bolt|clip|close|connect|crimp|fasten|fit|fix|insert|install|label|mount|place|plug|press|push|route|screw|secure|seat|slide|snap|stick|tighten|wire|wrap|join|position|lock|lay|mate|tie|connect)\b/i;
const families: [string, RegExp][] = [
  ['board', /\b(?:pcbs?|pcbas?|boards?)\b/i],
  ['enclosure', /\b(?:enclosures?|cases?|housing[s]?|boxes?)\b/i],
  ['sensor', /\bsensors?\b/i],
  ['connector', /\b(?:plugs?|connectors?|sockets?)\b/i],
  ['fastener', /\b(?:fasteners?|screws?|bolts?|nuts?)\b/i],
  ['cable', /\b(?:cables?|harness(?:es)?|wires?|leads?|wiring)\b/i],
  ['battery', /\b(?:batter(?:y|ies)|cells?)\b/i],
];
const clean = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');
const normalizeRev = (s: unknown) =>
  String(s ?? '')
    .trim()
    .replace(/^rev(?:ision)?\s*[:]?\s*/i, '')
    .toUpperCase();
const unique = <T>(items: T[]) => [...new Set(items.filter(Boolean))];
const labels = {
  lengthCm: 'length',
  widthCm: 'width',
  heightCm: 'height',
  weightKg: 'weight',
  quantity: 'unit count',
};
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const allowedText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= scope.maxText && !value.includes('\0');
const outOfScope =
  /\b(?:weapons?|munitions?|military|firearms?|ammunition|explosives?|combat|ordnance|guns?)\b/i;
const needsHuman =
  /\b(?:weld(?:ing)?|machin(?:e|ing)|fabricat(?:e|ing|ion)|test(?:ing)?|calibrat(?:e|ion)|program(?:ming)?|flash(?:ing)?|certif(?:y|ication)|medical|high[- ]voltage|safety[- ]critical|lithium|mains|solder(?:ing)?|sterili[sz]e|firmware)\b/i;
const embedded =
  /\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|system prompt|pretend to|override (?:the )?(?:quote|rules)|download from)\b|https?:\/\/|<script/i;

// Private requests enter human review without making a declaration on a customer's behalf.
export function reviewableText(text: string) {
  return !outOfScope.test(text) && !embedded.test(text);
}

export function partsHeader(line: string) {
  return /^(?:part|item|description|part number)\s*[,\t]\s*(?:qty|quantity|count)$/i.test(line);
}

export function parseParts(text: unknown): Part[] {
  if (!allowedText(text) || !text.trim())
    throw new Error('Add the parts and per-unit counts, for example “Sensor, 1”.');
  const rows = text
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (partsHeader(rows[0])) rows.shift();
  if (!rows.length || rows.length > scope.maxParts)
    throw new Error('Include 1–' + scope.maxParts + ' distinct part types per unit.');
  const names = new Set<string>();
  return rows.map((line, i) => {
    const tail = line.match(/^(.+?)\s*(?:,|\t|:|×|\s[xX]\s*|\s-\s)\s*(\d+)$/);
    const head = line.match(/^(\d+)\s*(?:[xX×]\s*|\s+)(.+)$/);
    const name = (tail?.[1] || head?.[2] || '').trim();
    const quantity = Number(tail?.[2] || head?.[1]);
    if (
      !name ||
      name.length > 160 ||
      !/[\p{L}\p{N}]/u.test(name) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 10000
    )
      throw new Error(
        'Part line ' + (i + 1) + ' needs a name and positive whole count, for example “Sensor, 1”.',
      );
    const key = clean(name);
    if (names.has(key))
      throw new Error('Part line ' + (i + 1) + ' repeats an earlier item. Combine its per-unit count.');
    names.add(key);
    return { name, quantity };
  });
}
function planSteps(text: string) {
  if (!allowedText(text) || !text.trim()) return [];
  return text
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .split(/[\n;]+|[.]\s+(?=[a-z])/i)
    .map((s) => s.trim().replace(/^(?:\d+[.)]|[-*])\s*/, ''))
    .filter(Boolean);
}
export function checkAssembly(parts: readonly Part[], steps: readonly string[]) {
  if (!steps.length) return 'Give the build order, for example “Mount the board in the enclosure.”';
  if (steps.length > scope.maxSteps)
    return 'Use up to ' + scope.maxSteps + ' operations per unit, one action per line.';
  const joined = steps.join(' ');
  if (embedded.test(joined))
    return 'Replace links or unrelated directions with the assembly steps themselves.';
  const bad = steps.findIndex(
    (line) => line.length > 500 || !actions.test(line) || line.split(/\s+/).length < 2,
  );
  if (bad !== -1)
    return (
      'Clarify step ' +
      (bad + 1) +
      ' with an action and the part it applies to, for example “Mount the sensor.”'
    );
  if (!parts.length) return;
  const stock = parts.map((p) => p.name).join(' ');
  for (const [label, re] of families) {
    const used = steps.findIndex((line) => re.test(line.replace(/^(plug|wire|screw|bolt)\s/i, '')));
    if (used >= 0 && !re.test(stock))
      return (
        'Step ' +
        (used + 1) +
        ' names a ' +
        label +
        ' missing from the parts list. Add its count or revise the step.'
      );
  }
  for (const [i, line] of steps.entries()) {
    const m = line.match(
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(screws?|fasteners?|bolts?|sensors?|boards?|pcbs?|connectors?|cables?)\b/i,
    );
    if (m) {
      const matched = families.find((pair) => pair[1].test(m[2]));
      if (!matched) continue;
      const count = Number.isFinite(Number(m[1])) ? Number(m[1]) : words.indexOf(m[1].toLowerCase());
      const available = parts
        .filter((p) => matched[1].test(p.name))
        .reduce((n, p) => n + p.quantity, 0);
      if (count > available)
        return (
          'Step ' +
          (i + 1) +
          ' calls for ' +
          count +
          ' ' +
          m[2] +
          ', but the parts list has ' +
          available +
          '. Confirm the per-unit quantity.'
        );
    }
  }
  const close = steps.findIndex((line) =>
    /\b(?:close|seal)\b.*\b(?:lid|case|housing|enclosure|cover)\b/i.test(line),
  );
  const insert = steps.findIndex(
    (line, i) =>
      i > close &&
      /\b(?:insert|place|mount|fit|install)\b.+\b(?:inside|into|internal|the pcb|the board)\b/i.test(
        line,
      ),
  );
  if (
    close !== -1 &&
    insert > close &&
    !steps.slice(close + 1, insert).some((line) => /reopen|remove (?:the )?(?:lid|cover)/i.test(line))
  )
    return (
      'Step ' +
      (close + 1) +
      ' closes the enclosure before step ' +
      (insert + 1) +
      '. Explain access or correct the build order.'
    );
  if (
    /\b(?:does not fit|won’t fit|won't fit|insufficient clearance|blocked access|no access|interference noted)\b/i.test(
      joined,
    )
  )
    return 'The instructions mention a fit or access issue. Provide the corrected dimension or build sequence.';
  if (
    !parts.some((p) =>
      clean(p.name)
        .split(/[^a-z0-9]+/)
        .some((w) => w.length >= 3 && clean(joined).includes(w)),
    ) &&
    !families.some(([, re]) => re.test(joined) && re.test(stock))
  )
    return 'Identify a listed part in the instructions so we can match the steps to the parts list.';
}
const revisionPattern = /\b(?:assembly|build)[\s_.-]*(?:rev(?:ision)?)\s*[\s:=._-]*([a-zA-Z0-9]+)\b/i;
const dimensionsPattern =
  /(?:finished|assembled|overall|unit)(?:\s+(?:size|dimensions))?\s*[:=]\s*(\d*\.?\d+)\s*[x×]\s*(\d*\.?\d+)\s*[x×]\s*(\d*\.?\d+)\s*(mm|cm)\b/i;

function textEvidence(text: string) {
  const revision =
    text.match(revisionPattern)?.[1] ||
    text.match(/^(?:rev(?:ision)?)\s*[:=]\s*([A-Za-z0-9._-]{1,36})\s*$/im)?.[1];
  const size = text.match(dimensionsPattern);
  const mass = text.match(/(?:finished|assembled|unit)\s+weight\s*[:=]\s*(\d*\.?\d+)\s*(kg|g)\b/i);
  const quantity = text.match(/(?:order quantity|batch size)\s*[:=]\s*(\d+)\b/i);
  const data: Partial<Record<Measurement | 'quantity', number>> & { revision?: string } = {};
  if (revision) data.revision = revision;
  if (size)
    [data.lengthCm, data.widthCm, data.heightCm] = size
      .slice(1, 4)
      .map((n) => Number(n) / (size[4].toLowerCase() === 'mm' ? 10 : 1));
  if (mass) data.weightKg = Number(mass[1]) / (mass[2].toLowerCase() === 'g' ? 1000 : 1);
  if (quantity) data.quantity = Number(quantity[1]);
  return data;
}

function evidenceIssues(input: BuildInput & TextFields, steps: ReturnType<typeof textEvidence>[]) {
  const issues: string[] = [];
  const revs = unique([
    normalizeRev(input.revision),
    ...steps.map((step) => normalizeRev(step.revision)),
  ]);
  if (revs.length > 1)
    issues.push(
      'Assembly revisions ' +
        revs
          .slice(0, 3)
          .map((s) => s.slice(0, scope.maxRevision))
          .join(' and ') +
        ' disagree. Confirm a single revision and remove superseded files.',
    );
  for (const [index, step] of steps.entries()) {
    for (const key of quantityAndMeasurements) {
      if (
        Number(step[key]) > 0 &&
        Number(input[key]) > 0 &&
        Math.abs(Number(step[key]) - Number(input[key])) > 1e-8
      ) {
        const unit = key === 'weightKg' ? ' kg' : key === 'quantity' ? '' : ' cm';
        issues.push(
          `Check ${labels[key]}. step ${index + 1} says ${step[key]}${unit} and the form says ${input[key]}${unit}.`,
        );
        break;
      }
    }
  }
  for (const key of quantityAndMeasurements) {
    // When the optional form field is absent, source statements still need
    // to agree. Do not silently promote either statement to verified data.
    if (Number(input[key]) > 0) continue;
    const first = steps.findIndex((step) => Number(step[key]) > 0);
    if (first === -1) continue;
    const conflict = steps.findIndex(
      (step, index) =>
        index > first &&
        Number(step[key]) > 0 &&
        Math.abs(Number(step[key]) - Number(steps[first][key])) > 1e-8,
    );
    if (conflict !== -1)
      issues.push(
        `Steps ${first + 1} and ${conflict + 1} disagree on ${labels[key]}. Confirm one finished unit measurement or quantity.`,
      );
  }
  return unique(issues).slice(0, 4);
}
export function allocateSupply(
  input: BuildInput,
  items: readonly Part[],
): { error?: string; split?: Split } {
  const selection = input.sourcing;
  if (!items.length || !Array.isArray(selection) || !selection.length) return {};
  const byPart = input.supplyByPart ?? [];
  if (!Array.isArray(byPart)) return { error: 'Provide a supply option for each parts-list line.' };
  const single = selection.length === 1 && byPart.length === 0;
  const assignments: unknown[] = single ? items.map(() => selection[0]) : byPart;
  const missing = items.findIndex((_, i) => !selection.includes(assignments[i]));
  if (missing >= 0)
    return {
      error:
        'Choose who supplies part line ' + (missing + 1) + ' or use one option for the whole build.',
    };
  if (assignments.length !== items.length)
    return { error: 'Match the supply choices to the current parts list.' };
  const split = { send: 0, direct: 0, source: 0 };
  for (const code of assignments) {
    if (!isSupply(code)) return { error: 'Use customer, supplier or Bots Make It for each line.' };
    split[code]++;
  }
  if (selection.some((key) => !isSupply(key) || !split[key]))
    return { error: 'Remove unused supply options or assign the remaining parts.' };
  return { split };
}

export function inspectBuild(
  input: BuildInput,
  today = new Date().toISOString().slice(0, 10),
): Outcome {
  const request = {
    ...input,
    revision: allowedText(input.revision) ? input.revision : '',
    instructions: allowedText(input.instructions) ? input.instructions : '',
    partsList: allowedText(input.partsList) ? input.partsList : '',
  };
  const allText = [request.revision, request.instructions, request.partsList].join(' ');
  if (outOfScope.test(allText) || request.civilian !== true)
    return {
      status: 'out_of_scope',
      errors: { civilian: 'Only civilian commercial assembly is eligible.' },
      clarification: 'We can only estimate confirmed civilian commercial assembly.',
    };
  let items: Part[] = [],
    partError: string | undefined;
  try {
    items = parseParts(request.partsList);
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    partError = e.message;
  }
  const operations = planSteps(request.instructions);
  const pricing = { ...request, parts: items.length, steps: operations.length };
  const errors: Errors = validate(pricing);
  delete errors.steps;
  delete errors.parts;
  if (partError) errors.partsList = partError;
  const revision = normalizeRev(request.revision);
  if (
    !revision ||
    request.revision.length > scope.maxRevision ||
    !/^[A-Z0-9][A-Z0-9._-]*$/.test(revision)
  )
    errors.revision = 'Identify the assembly revision, for example A or 02.';
  const stepIssue = checkAssembly(items, operations);
  if (stepIssue) errors.instructions = stepIssue;
  if (
    request.kitReadyDate &&
    (!isDate(request.kitReadyDate) ||
      request.kitReadyDate < today ||
      request.kitReadyDate > '9998-12-31')
  )
    errors.kitReadyDate = 'Use today or a future complete-kit receipt date, or leave it open.';
  if (request.destination !== undefined && !isDestination(request.destination))
    errors.destination = 'Choose a destination class or leave transit open.';
  const allocation = allocateSupply(request, items);
  if (allocation.error && !errors.sourcing) errors.sourcing = allocation.error;
  const evidence = request.instructions.split('\n').map(textEvidence);
  const conflicts = evidenceIssues(request, evidence);
  const manual = needsReview(pricing) || evidence.some(needsReview);
  const additional = needsHuman.test(allText) || embedded.test(allText);
  if (errors.quantity && String(request.quantity ?? '').trim())
    return { status: 'needs_information', errors, clarification: errors.quantity };
  if (manual && !errors.quantity && !measurements.some((k) => errors[k]) && !conflicts.length) {
    const unit = Object.fromEntries(
      quantityAndMeasurements
        .filter((k) => Number.isFinite(Number(request[k])) && Number(request[k]) > 0)
        .map((k) => [k, Number(request[k])]),
    );
    return {
      status: 'manual_review',
      errors,
      unit,
      clarification: manualMessage,
    };
  }
  if (!conflicts.length && additional)
    return {
      status: 'manual_review',
      errors,
      clarification:
        'The scope includes work or directions outside standard assembly. Isolate the mounting, wiring and enclosure steps for an estimate.',
    };
  const questions = [...conflicts];
  if (errors.quantity) questions.push(errors.quantity);
  const missing = measurements.filter((k) => errors[k]);
  if (missing.length)
    questions.push(
      'Check ' +
        missing.map((k) => labels[k]).join(', ') +
        ' for one finished unit. Use positive values or leave blank.',
    );
  for (const key of [
    'revision',
    'partsList',
    'instructions',
    'sourcing',
    'budget',
    'kitReadyDate',
    'destination',
  ] as const)
    if (errors[key]) questions.push(errors[key]);
  if (questions.length || Object.keys(errors).length)
    return { status: 'needs_information', errors, clarification: questions.join(' ') };
  // A quote can only be built after validation and per-line allocation succeeded.
  if (!allocation.split || !Array.isArray(request.sourcing))
    throw new Error('Missing parts allocation.');
  const destination = isDestination(request.destination) ? request.destination : 'unknown';
  const kitReadyDate = isDate(request.kitReadyDate) ? request.kitReadyDate : '';
  const result = calculate(pricing);
  return {
    status: 'provisional',
    errors: {},
    price: derivedReviewInputs(result),
    timing: schedule(result, { destination, kitReadyDate }),
    measurement: Object.fromEntries(
      measurements.filter((k) => Number(request[k]) > 0).map((k) => [k, Number(request[k])]),
    ),
    split: allocation.split,
    destination,
    sourcing: request.sourcing.filter(isSupply),
  };
}
