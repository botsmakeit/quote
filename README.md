# Bots Make It quote

MIT-licensed shared TypeScript planning engine for [Bots Make It](https://botsmakeit.com/). The website and local tools use this source, with one deterministic calculation. No actual supplier or negotiated rates, accepted quote prices, customer files, credentials or identities are included.

## Agent-first local use

Give your own approved AI agent the [source-analysis prompt](./bots-make-it-quote-kit.txt)
and the original project files you authorize it to inspect (BOM, CAD, PDFs,
images, assembly and quality requirements). The agent reads those original
sources, cites evidence, reconciles conflicts, asks for missing facts and
prepares a provisional assembly/quality plan and cost ledger. Do not replace
originals with anonymous counts or summaries when analyzing the design.
Keep one local coverage row for every supplied original, even a duplicate,
unsupported or skipped file. Record inspected scope/evidence locations and
why anything remains limited or pending. A CAD summary is not a full CAD
inspection; use an authorized suitable tool or record the limitation. The
calculator itself does not inspect original source files.

The repository does not run an AI model or automatically transfer files.
Choose the agent and inference provider yourself; even a local app may use
cloud inference, so check the provider permissions before authorizing file
access. The optional BMI numeric advisory and final approved quote request
are separate from source analysis.

Install Bun, clone this repository, then use the deterministic tools on the
reviewed inputs your agent prepares:

```sh
git clone https://github.com/botsmakeit/quote.git
cd quote
bun quote.ts --blank > calculator.json
bun quote.ts calculator.json
bun quote.ts --assembly request.json
bun quote.ts --rates
bun quote.ts --cost ledger.example.json
bun quote.ts --catalog ledger.example.json
```

Save the [assembly request example](https://botsmakeit.com/agents/example.json) as `request.json` before running `--assembly`. Each CLI command takes exactly the inputs shown by `--help`; it rejects extra files or unknown options instead of ignoring them. The assembly estimator accepts reviewed structured facts; it is not a raw CAD/PDF/image reader or a substitute for the agent’s source analysis. Totals are integer EUR cents. Component rates may retain fractional cents. The example ledger and public hourly planning rates are assumptions, not supplier quotes or current contracted rates. Unknown costs stay unknown. A planning estimate is not an accepted quote and cannot submit an order.

A reviewed supplier pack/tier or grouped operation tied to a specific batch may set
`batchQuantity` on its `basis: "batch"` cost row. The same ledger rejects a
changed order quantity until those rows are reviewed again. A fixed batch setup
or an ordinary per-unit expense needs no pin. For example, 20 pieces per unit
require one 200-piece pack for 10 units but two packs for 11; use
`purchasePacks({ perUnit: 20, quantity: 11, packSize: 200 })` and preserve the
exact pack price and source on the row. If a supplier has a different minimum
order and order multiple, pass both: `purchasePacks({ perUnit: 25, quantity: 1,
packSize: 10, minimum: 20 })` buys 30, not 40. Use the reviewed price tier for
the resulting purchase quantity and add applicable freight separately. This is
planning, not available stock or an approved procurement decision.

Optional browser calculator: open the HTML file from [Releases](https://github.com/botsmakeit/quote/releases), or generate it locally using `bun run build` and open `out/bots-make-it-local-quote.html`. No backend or account is required. Import/Export in the HTML handles an aggregate cost summary (not original project files or an itemized ledger). Use the CLI for detailed ledger estimates.

The itemized calculator export can retain fractional-cent consumption rates in
`parts[].price` (up to eight decimal places in EUR). Each material row is extended
over the batch and rounded once by the shared ledger. The displayed per-unit
parts amount is a rounded one-unit reference, not a whole-pack purchase quote.
Use the detailed ledger for actual minimum order, whole-pack and landed cash
requirements.

The CLI supports Node 24.11+ native TypeScript too: `node quote.ts --help`. The build itself uses Bun.

## Optional online advisory

This repository’s deterministic tools run on your device by default; your chosen AI agent/provider is separate. Explicitly choosing the online advisory button or invoking `bun quote.ts --review request.json` sends one bounded request to https://botsmakeit.com/agents/review: only the unit count, operation count, distinct part-type count, sourcing flag and explicit civilian confirmation. No source text/files, names, dimensions, costs, budget, identity or source hashes. Normal connection metadata may be visible to the website. Its response is separate, provisional and never changes the local estimate. If the service is unavailable the local result remains usable.

Never put customer designs or private evidence in this repository.

## Agent-assisted quote requests

Run `bun quote.ts --handoff` (or `node quote.ts --handoff`) to print a local review checklist; no network request or upload occurs. A local agent can also obtain the blank checklist from the read-only `quote_draft_template` WebMCP or public MCP tool. Do not provide private request data to those tools.

After local analysis, have the agent fill the checklist locally and ask you to approve the exact quantity, destination country, sourcing, signed-in account and file list (names, sizes and hashes) before transmitting anything. Show any original omitted from the upload and why, rather than silently dropping or converting it. Review the selected files themselves and the [Bots Make It privacy notice](https://botsmakeit.com/privacy/), which describes how authorized staff may use the configured AI provider to analyze submitted text, PDFs and images for quote preparation. Native CAD is summarized locally. No automatic pricing or approval occurs. Authorize the agent to use the existing [Get a quote](https://botsmakeit.com/quote/) form in your signed-in browser only for that exact approved request. Do not share browser credentials with the agent or allow direct private API calls.

The agent can select approved files and enter the reviewed values, use Request quote to check the account and verify the review screen, then use Send for review under your explicit approval. Changes to the request or disclosed data handling require new approval. Check My orders for a confirmed request ID, especially before retrying an ambiguous submission. This only requests human review; it cannot place an order, accept a price or pay.

## Releases

Develop the engine here. Use `bun install`, `bun run typecheck`, `bun run build`. Review the generated HTML's dependency allowlist and CSP before release. Tag the reviewed commit and attach the generated HTML to the GitHub release. The website and backend pin this exact public commit, not a mutable branch. There is no separate website copy or build output.

[MIT license](./LICENSE)
