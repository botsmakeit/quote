# Bots Make It quote

MIT-licensed shared TypeScript planning engine for [Bots Make It](https://botsmakeit.com/). The website and local tools use this source, with one deterministic calculation. No actual supplier or negotiated rates, accepted quote prices, customer files, credentials or identities are included.

## Local use

Install Bun, clone this repository, then:

```sh
bun quote.ts --blank > calculator.json
bun quote.ts calculator.json
bun quote.ts --assembly request.json
bun quote.ts --cost ledger.example.json
bun quote.ts --catalog ledger.example.json
```

The versioned [assembly request example](https://botsmakeit.com/agents/example.json) can be saved locally. All amounts are integer EUR cents. The example ledger and public hourly planning rates are assumptions, not supplier quotes or current contracted rates. Unknown costs stay unknown. A planning estimate is not an accepted quote and cannot submit an order.

A reviewed supplier pack/tier or grouped operation tied to a specific batch may set
`batchQuantity` on its `basis: "batch"` cost row. The same ledger rejects a
changed order quantity until those rows are reviewed again. A fixed batch setup
or an ordinary per-unit expense needs no pin. For example, 20 pieces per unit
require one 200-piece pack for 10 units but two packs for 11; use
`purchasePacks({ perUnit: 20, quantity: 11, packSize: 200 })` and preserve the
exact pack price and source on the row. This is planning, not available stock or an
approved procurement decision.

Optional browser calculator: open the HTML file from [Releases](https://github.com/botsmakeit/quote/releases), or generate it locally using `bun run build` and open `out/bots-make-it-local-quote.html`. No backend or account is required.

The itemized calculator export can retain fractional-cent consumption rates in
`parts[].price` (up to eight decimal places in EUR). Each material row is extended
over the batch and rounded once by the shared ledger. The displayed per-unit
parts amount is a rounded one-unit reference, not a whole-pack purchase quote.
Use the detailed ledger for actual minimum order, whole-pack and landed cash
requirements.

The CLI supports Node 24.11+ native TypeScript too: `node quote.ts --help`. The build itself uses Bun.

## Optional online advisory

All calculation and intake processing stays on your device by default. Explicitly choosing the online advisory button or invoking `bun quote.ts --review request.json` sends one bounded request to https://botsmakeit.com/agents/review: only the unit count, operation count, distinct part-type count, sourcing flag and explicit civilian confirmation. No source text/files, names, dimensions, costs, budget, identity or source hashes. Normal connection metadata may be visible to the website. Its response is separate, provisional and never changes the local estimate. If the service is unavailable the local result remains usable.

The [plain-text starter](./bots-make-it-quote-kit.txt) is only a prompt for approved tools. A locally running AI app does not guarantee confidentiality; check cloud sync and external tools. Never put customer designs or private evidence in this repository.

## Agent-assisted quote requests

Run `bun quote.ts --handoff` (or `node quote.ts --handoff`) to print a local review checklist; no network request or upload occurs. A local agent can also obtain the blank checklist from the read-only `quote_draft_template` WebMCP or public MCP tool. Do not provide private request data to those tools.

After local analysis, have the agent fill the checklist locally and ask you to approve the exact quantity, destination country, sourcing, identity, file list (names, sizes and hashes) and any optional AI analysis before transmitting anything. Review the selected files themselves. Authorize the agent to use the existing [Get a quote](https://botsmakeit.com/quote/) form in your signed-in browser only for that exact approved request. Keep separate AI analysis consent off unless you approve it. Do not share browser credentials with the agent or allow direct private API calls.

The agent can select approved files and enter the reviewed values, use Request quote to check the account and verify the review screen, then use Send for review under your explicit approval. Changes require new approval. Check My orders for a confirmed request ID, especially before retrying an ambiguous submission. This only requests human review; it cannot place an order, accept a price or pay.

## Releases

Develop the engine here. Use `bun install`, `bun run typecheck`, `bun run build`. Review the generated HTML's dependency allowlist and CSP before release. Tag the reviewed commit and attach the generated HTML to the GitHub release. The website and backend pin this exact public commit, not a mutable branch. There is no separate website copy or build output.

[MIT license](./LICENSE)
