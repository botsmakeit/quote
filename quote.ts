#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { blank, calculate, exportInputs, importInputs } from './calculator.ts';
import { costBuild } from './costing.ts';
import { estimateForCatalog, rates } from './pricing.ts';
import { commercialPreflight } from './commercial.ts';
import { applySlicePlan } from './slice-ledger.ts';
import { localAssemblyFile, readLocalFile } from './local/cli.ts';
import { quoteHandoff } from './agent.ts';

try {
  const args = process.argv.slice(2);
  const [arg, file, evidence] = args;
  const operands = !arg || ['--help', '--blank', '--handoff', '--rates'].includes(arg) ? 0
    : arg === '--slice-plan' ? 2
    : ['--assembly', '--review', '--cost', '--catalog', '--commercial'].includes(arg) ? 1
    : arg.startsWith('-') ? -1 : 0;
  if (operands < 0 || args.length !== (arg ? 1 + operands : 0))
    throw Error('Use exactly the inputs shown by quote.ts --help. Original project files must be reviewed separately by your authorized agent.');
  if (!arg || arg === '--help') {
    console.log('bun quote.ts --blank > calculator.json\nbun quote.ts calculator.json\nbun quote.ts --assembly request.json\nbun quote.ts --review request.json  # explicit optional aggregate-only online advisory\nbun quote.ts --handoff  # local approval checklist; no network\nbun quote.ts --rates\nbun quote.ts --cost ledger.json\nbun quote.ts --catalog ledger.json\nbun quote.ts --commercial ledger.json\nbun quote.ts --slice-plan ledger.json evidence.json\nPrices are integer cents, nonbinding and never submitted.');
  } else if (arg === '--blank') {
    console.log(exportInputs(blank));
  } else if (arg === '--handoff') {
    console.log(JSON.stringify(quoteHandoff, null, 2));
  } else if (arg === '--rates') {
    console.log(JSON.stringify({
      technical: { rateCents: rates.laborHourly * 100, rateQuantity: 60 },
      routine: { rateCents: rates.handlingHourly * 100, rateQuantity: 60 },
    }, null, 2));
  } else if (arg === '--assembly' || arg === '--review') {
    console.log(JSON.stringify(await localAssemblyFile(file, arg === '--review'), null, 2));
  } else if (arg === '--slice-plan') {
    const input = JSON.parse(readFileSync(file, 'utf8'));
    const { plan, results } = JSON.parse(readFileSync(evidence, 'utf8'));
    console.log(JSON.stringify(applySlicePlan(input, plan, results), null, 2));
  } else if (arg === '--cost' || arg === '--catalog' || arg === '--commercial') {
    const input = JSON.parse(readFileSync(file, 'utf8'));
    console.log(JSON.stringify(arg === '--cost' ? costBuild(input) :
      arg === '--catalog' ? estimateForCatalog(input) : commercialPreflight(input), null, 2));
  } else {
    console.log(JSON.stringify(calculate(importInputs(readLocalFile(arg))), null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid input.');
  process.exitCode = 1;
}
