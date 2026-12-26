import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { realpathSync } from 'node:fs';

const root = import.meta.dir;
const output = process.argv[2] ? resolve(process.argv[2]) : join(root, '../out');
const entry = join(root, 'browser.ts');
const { outputs, metafile } = await Bun.build({
  entrypoints: [entry],
  format: 'iife',
  target: 'browser',
  env: 'disable',
  minify: true,
  metafile: true,
});

// Fail closed on new dependencies. Only the shared public planning engine,
// exact anonymous advisory client and local browser controls enter the download.
const inputs = new Set(Object.keys(metafile.inputs).map((file) => realpathSync(resolve(file))));
const allowed = [entry, ...['calculator','costing','scope','pricing','estimate','schedule','intake','agent','remote-review']
  .map(name => resolve(root,`../${name}.ts`))].map(file=>realpathSync(file));
if (
  inputs.size !== allowed.length || allowed.some(file=>!inputs.has(file)) ||
  outputs.length !== 1 ||
  Object.values(metafile.outputs).some((file) => file.imports.length)
)
  throw Error('Review the local calculator dependencies before building a new download.');

const script = await outputs[0].text();
if (/<\/script/i.test(script)) throw Error('Cannot safely inline this script.');
const hash = createHash('sha256').update(script).digest('base64');
const template = await Bun.file(join(root, 'page.html')).text();
await Bun.write(
  join(output, 'bots-make-it-local-quote.html'),
  template
    .replace('__HASH__', hash)
    .replace('<!-- local-calculator -->', () => `<script>${script}</script>`),
);
