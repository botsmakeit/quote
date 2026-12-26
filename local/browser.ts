import { blank, calculate, money, parseCents, exportInputs, importInputs, maxBytes } from '../calculator.ts';
import { rangeMessage } from '../scope.ts';
import { localAssemblyReview, requestReview } from '../remote-review.ts';

const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!;
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
const fields = document.querySelector('fieldset')!;
const notice = document.querySelector('#notice')!;
const file = input('file');
const keys = ['quantity', 'setup', 'unitCost', 'vatPercent'] as const;

function summary() {
  const data = { ...blank, parts: [] };
  for (const key of keys) data[key] = input(key).value;
  return data;
}

function display(id: string, cents?: number | null) {
  document.getElementById(id)!.textContent = cents == null ? '—' : money(cents);
}

function render(message = '', failed = false) {
  let result;
  try {
    result = calculate(summary());
  } catch (error) {
    failed = true;
    message ||= error instanceof Error ? error.message : 'Check your numbers.';
  }
  button('export').disabled = !result;
  notice.classList.toggle('error', failed);
  notice.textContent = message;
  display('batch', result?.batchCents);
  display('unit', result?.unitCents);
  display('gross', result?.grossCents);
}

button('export').onclick = () => {
  const data = new Blob([exportInputs(summary())], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(data);
  link.download = 'cost-summary.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

button('import').onclick = () => file.click();
file.onchange = async () => {
  const selected = file.files?.[0];
  file.value = '';
  if (!selected) return;
  fields.disabled = button('import').disabled = button('export').disabled = true;
  let failed = false;
  try {
    if (!/\.json$/i.test(selected.name) || selected.size > maxBytes) throw Error();
    const data = importInputs(new Uint8Array(await selected.arrayBuffer()));
    if (data.parts.length) throw Error();
    for (const key of keys) input(key).value = data[key];
  } catch {
    failed = true;
  }
  fields.disabled = button('import').disabled = false;
  render(
    failed
      ? 'Use a version 1 JSON summary up to 64 KiB with no itemized parts. Your inputs are unchanged.'
      : 'Summary imported. Totals recalculated.',
    failed,
  );
};

fields.oninput = () => render();
document.querySelector('#example')!.textContent = exportInputs(blank);
fields.disabled = button('import').disabled = false;
render();

// A separate assembly scope uses the ordinary shared local intake and price
// engine; it never includes these text fields in the optional service request.
const assemblyFields = document.querySelector<HTMLFieldSetElement>('#assembly-fields')!;
const assemblyEstimate = document.querySelector('#assembly-estimate')!;
const advisory = document.querySelector('#assembly-advisory')!;
const reviewButton = button('assembly-review');
const value = (id: string) => document.querySelector<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('#assembly-'+id)!.value;
let revision = 0;
function assemble() {
  const invalid = (clarification: string) => ({
    local: { status: 'needs_information' as const, clarification }, request: null,
  });
  const quantity = value('quantity').trim();
  if (!/^[1-9][0-9]*$/.test(quantity)) return invalid(rangeMessage);
  let cents;
  try {
    cents = parseCents(value('budget'));
  } catch {
    return invalid('Enter euros with up to two decimal places and no thousands separators.');
  }
  return localAssemblyReview({
    quantity:Number(quantity),revision:value('revision'),sourcing:[value('sourcing')],
    ...(cents !== null && { budget: cents / 100 }),
    partsList:value('parts'),instructions:value('steps'),civilian:input('assembly-civilian').checked,
  });
}
function showAssembly() {
  revision++;
  advisory.textContent = '';
  const { local,request } = assemble();
  reviewButton.disabled = !request;
  if (local.status !== 'provisional' || !('price' in local)) {
    assemblyEstimate.textContent = local.clarification;
    return;
  }
  const price = local.price;
  assemblyEstimate.textContent = `Local planning estimate: ${money(price.total!)} before VAT and freight (${money(price.setup)} setup; ${money(price.labor)} assembly/handling per unit).${price.sourced && !price.hasBudget ? ' Sourced parts are not priced.' : ''} Human review required.`;
}
assemblyFields.oninput = showAssembly;
reviewButton.onclick = async () => {
  const {request} = assemble();
  if (!request) return;
  const current = ++revision;
  reviewButton.disabled = true;
  advisory.textContent = 'Requesting an optional aggregate-only advisory…';
  const result = await requestReview(request);
  if (current !== revision) return;
  reviewButton.disabled = false;
  advisory.textContent = result?.status === 'provisional'
    ? `Online advisory: ${money(result.setupCents)} setup; ${money(result.laborPerUnitCents)} assembly/handling per unit. Does not include parts, VAT or freight. Local estimate unchanged. Human review required.`
    : 'Online advisory unavailable. Local estimate unchanged.';
};
assemblyFields.disabled = false;
