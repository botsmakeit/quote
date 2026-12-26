import { inputSchema, measurements } from './scope.ts';
import { inspectBuild } from './intake.ts';
import { planning } from './schedule.ts';

export const serviceInfo = {
  version: 1,
  scope:
    'Assembly for one-offs and small batches, for individuals, makers and teams. Give a positive whole quantity. Size and weight are optional. Some builds need individual review before pricing or scheduling.',
  guide: '/agents/',
  schema: '/agents/estimate.schema.json',
  estimate: '/quote/',
  pricing:
    'Provisional EUR amounts in integer cents. One-time setup + quantity × (assembly labor per unit + sourced-parts allowance per unit).',
  timing:
    'Provisional working days after all kits arrive. Unavailable transit is null. Human review can change price and timing.',
  exclusions:
    'No geometry verification, fabrication pricing, submission, approval, payment, booking or outreach.',
};
// A local agent may prepare the existing authenticated form. This is a blank
// local review checklist, not a submission API or permission to upload.
export const quoteHandoff = {
  version: 2,
  review: 'https://botsmakeit.com/quote/',
  privacy: 'https://botsmakeit.com/privacy/',
  template: {
    quantity: null, country: null, sourcing: null,
    attachments: [],
  },
  instructions: [
    'First use the source-analysis prompt in https://github.com/botsmakeit/quote/blob/main/bots-make-it-quote-kit.txt with the original project files authorized for your chosen agent/provider. Review exact source facts, conflicts and missing information in that authorized workspace; the optional BMI numeric advisory is not file analysis.',
    'Account for every supplied original locally, including duplicates, limited, unsupported or skipped files. Record inspected scope, exact evidence locations and reasons for pending or incomplete coverage. A CAD summary is not full CAD inspection; use authorized suitable tools or state the limitation.',
    'Complete this only locally: positive whole quantity, destination country, and who supplies the parts. Use send, direct, source or their applicable + combination in that order.',
    'List each exact file to share by local name, byte size and SHA-256. Show any original excluded from this approved upload with the reason; never silently omit or convert a source. Do not send this checklist, filenames, hashes or any private data to public MCP or the online advisory.',
    'Show the human the complete request and destination, their signed-in account, and the exact files and data to be shared. Read the current Bots Make It privacy notice together: staff may use the configured AI provider to analyze submitted text, PDFs and images; CAD files are summarized locally. This supports quote preparation, not automatic pricing or approval.',
    'Ask for explicit approval of that exact request before uploading or submitting. Changes to the files, quantity, country, sourcing or account require renewed approval. If the disclosed data handling changes, obtain renewed approval.',
    'Use the existing Get a quote form in the signed-in browser; do not extract credentials or call private APIs directly. Choose the approved files and enter quantity and country. Request quote checks the account and opens review. Verify the exact file bytes and reviewed values again, select sourcing, acknowledge the privacy notice and Send for review only within the human approval.',
    'Verify the returned request in My orders. If submission is uncertain, check My orders before retrying. Do not place an order, approve a price, make a payment or promise delivery.',
  ],
  submitted: false,
} as const;

export function quoteForAgent(input: unknown) {
  const invalid = (message: string) => ({
    status: 'needs_information' as const,
    clarification: message,
  });
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return invalid('Provide one assembly request.');
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(inputSchema.properties, key))
      return invalid('Only use fields in /agents/estimate.schema.json. No file bytes, links or notes.');
    const { type, maxLength }: { type: string; maxLength?: number } =
      inputSchema.properties[key as keyof typeof inputSchema.properties];
    const valid =
      type === 'array'
        ? Array.isArray(value) &&
          value.length <= (key === 'supplyByPart' ? inputSchema.properties.supplyByPart.maxItems : 3) &&
          value.every((v) => typeof v === 'string' && v.length <= 12)
        : type === 'string'
          ? typeof value === 'string' && value.length <= (maxLength || 32)
          : type === 'boolean'
            ? typeof value === 'boolean'
            : Number.isFinite(value);
    if (!valid) return invalid('Check ' + key + ' against /agents/estimate.schema.json.');
  }
  const result = inspectBuild(input);
  if (result.status !== 'provisional')
    return { status: result.status, clarification: result.clarification };
  return {
    status: result.status,
    currency: 'EUR',
    unit: 'cents',
    price: result.price,
    timing: result.timing,
    supplySplit: result.split,
    assumptions: {
      ...planning,
      origin: 'Complete kits received',
      carrierVerified: false,
      geometryVerified: false,
      measurementsProvided: measurements.every((key) => key in result.measurement),
      sourcePartsUnpriced: result.price.sourced && !result.price.hasBudget,
    },
    reviewRequired: true,
    submitted: false,
  };
}

type ToolResults = {
  assembly_requirements: typeof serviceInfo;
  estimate_assembly: ReturnType<typeof quoteForAgent>;
  quote_draft_template: typeof quoteHandoff;
};
export type AssemblyTool = {
  [K in keyof ToolResults]: {
    name: K;
    description: string;
    inputSchema: object;
    annotations: { readOnlyHint: true };
    execute: (input: unknown) => Promise<ToolResults[K]>;
  };
}[keyof ToolResults];
type Registry = { registerTool: (tool: AssemblyTool, options: { signal: AbortSignal }) => unknown };
export function registerTools(registry?: Registry | null, onReady = () => {}, onError = () => {}) {
  if (typeof registry?.registerTool !== 'function') return;
  const controller = new AbortController();
  const tools: AssemblyTool[] = [
    {
      name: 'assembly_requirements',
      description: 'Read accepted scope, limits, estimate units, links and exclusions.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: async () => serviceInfo,
    },
    {
      name: 'quote_draft_template',
      description: 'Read the blank local review and approved browser handoff checklist. Accepts no customer data and cannot upload or submit.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: async () => quoteHandoff,
    },
    {
      name: 'estimate_assembly',
      description:
        'Check one civilian assembly build and return a provisional price and working-day range locally. Requires explicit civilian confirmation. No file upload, review, submission or booking.',
      inputSchema,
      annotations: { readOnlyHint: true },
      execute: async (input: unknown) => quoteForAgent(input),
    },
  ];
  let ready = 0;
  for (const tool of tools) {
    try {
      const operation = registry.registerTool(tool, { signal: controller.signal });
      Promise.resolve(operation)
        .then(() => {
          if (++ready === tools.length && !controller.signal.aborted) onReady();
        })
        .catch(() => {
          controller.abort();
          onError();
        });
    } catch {
      controller.abort();
      onError();
      break;
    }
  }
  return () => controller.abort();
}
