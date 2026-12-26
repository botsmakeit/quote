import { quoteForAgent } from './agent.ts';
import { calculate } from './estimate.ts';
import { instantPlanning, scope } from './scope.ts';

// The only optional service request. Do not send a design, cost, budget,
// dimensions, filename, source hash, user identity or open-ended text.
export const reviewEndpoint = 'https://botsmakeit.com/agents/review';
export const reviewMaxBytes = 1024;
export type ReviewRequest = {
  version: 1;
  quantity: number;
  steps: number;
  parts: number;
  sourced: boolean;
  civilian: true;
};
export type ReviewResponse =
  | { version: 1; status: 'unavailable' }
  | { version: 1; status: 'provisional'; setupCents: number; laborPerUnitCents: number; reviewRequired: true };

function exact<K extends string>(value: unknown, keys: readonly K[]): value is Record<K, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
const count = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;
const money = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000;

export function parseReviewRequest(input: unknown): ReviewRequest | null {
  if (!exact(input, ['version','quantity','steps','parts','sourced','civilian'] as const) ||
      input.version !== 1 || input.civilian !== true || typeof input.sourced !== 'boolean' ||
      !count(input.quantity, instantPlanning.quantity) || !count(input.steps, scope.maxSteps) ||
      !count(input.parts, scope.maxParts)) return null;
  return { version:1, quantity:input.quantity, steps:input.steps, parts:input.parts,
    sourced:input.sourced, civilian:true };
}

export function parseReviewResponse(input: unknown): ReviewResponse | null {
  if (exact(input, ['version','status'] as const) && input.version === 1 && input.status === 'unavailable')
    return { version:1,status:'unavailable' };
  if (!exact(input, ['version','status','setupCents','laborPerUnitCents','reviewRequired'] as const) ||
      input.version !== 1 || input.status !== 'provisional' || input.reviewRequired !== true ||
      !money(input.setupCents) || !money(input.laborPerUnitCents) || !input.laborPerUnitCents) return null;
  return { version:1,status:'provisional',setupCents:input.setupCents,
    laborPerUnitCents:input.laborPerUnitCents,reviewRequired:true };
}

// Identical deterministic engine; no private rate values, material allowance or
// total are returned. This is a separate advisory, never an accepted offer.
export function deterministicReview(input: ReviewRequest): ReviewResponse {
  const request = parseReviewRequest(input);
  if (!request) return { version:1,status:'unavailable' };
  const result = calculate({ quantity:request.quantity,steps:request.steps,parts:request.parts,
    sourcing:[request.sourced?'source':'send'],civilian:true });
  return { version:1,status:'provisional',setupCents:result.setup,laborPerUnitCents:result.labor,reviewRequired:true };
}

// Same strict local intake used by the online agent estimate. Raw text remains
// on-device; only the four allowlisted aggregate values and scope declaration
// can become a review request after the local estimate passes.
export function localAssemblyReview(input: unknown) {
  const local = quoteForAgent(input);
  const request = local.status === 'provisional' && 'price' in local ? parseReviewRequest({
    version:1,quantity:local.price.quantity,steps:local.price.steps,parts:local.price.parts,
    sourced:local.price.sourced,civilian:true,
  }) : null;
  return { local,request };
}

// Call only from an explicit user action. No redirect, credentials, referrer,
// retry, tracking identifier, or caller-selected destination. Keep the local
// estimate unchanged on any network, status, size or contract failure.
export async function requestReview(input: ReviewRequest): Promise<ReviewResponse | null> {
  const request = parseReviewRequest(input);
  if (!request) return null;
  try {
    const response = await fetch(reviewEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(request),credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)});
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/json' || !response.body) return null;
    const reader = response.body.getReader(), bytes = new Uint8Array(reviewMaxBytes);
    let size = 0;
    try {
      for (;;) {
        const { done,value } = await reader.read();
        if (done) break;
        if (size + value.length > bytes.length) return null;
        bytes.set(value,size); size += value.length;
      }
      return parseReviewResponse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size))));
    } finally { await reader.cancel().catch(()=>undefined); }
  } catch { return null; }
}
