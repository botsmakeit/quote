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

Optional browser calculator: open the HTML file from [Releases](https://github.com/botsmakeit/quote/releases), or generate it locally using `bun run build` and open `out/bots-make-it-local-quote.html`. No backend or account is required.

The CLI supports Node 24.11+ native TypeScript too: `node quote.ts --help`. The build itself uses Bun.

## Optional online advisory

All calculation and intake processing stays on your device by default. Explicitly choosing the online advisory button or invoking `bun quote.ts --review request.json` sends one bounded request to https://botsmakeit.com/agents/review: only the unit count, operation count, distinct part-type count, sourcing flag and explicit civilian confirmation. No source text/files, names, dimensions, costs, budget, identity or source hashes. Normal connection metadata may be visible to the website. Its response is separate, provisional and never changes the local estimate. If the service is unavailable the local result remains usable.

The [plain-text starter](./bots-make-it-quote-kit.txt) is only a prompt for approved tools. A locally running AI app does not guarantee confidentiality; check cloud sync and external tools. Never put customer designs or private evidence in this repository.

## Releases

Develop the engine here. Use `bun install`, `bun run typecheck`, `bun run build`. Review the generated HTML's dependency allowlist and CSP before release. Tag the reviewed commit and attach the generated HTML to the GitHub release. The website and backend pin this exact public commit, not a mutable branch. There is no separate website copy or build output.

[MIT license](./LICENSE)
