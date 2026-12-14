import {readFile} from 'node:fs/promises';
import {generate} from '@graphql-codegen/cli';
import config from '../codegen.ts';

const targets = Object.keys(config.generates);
const before = await Promise.all(targets.map(path => readFile(path, 'utf8')));
await generate(config, true);
for (const [index, path] of targets.entries()) {
  if (before[index] !== await readFile(path, 'utf8')) {
    throw new Error('Storefront generated types changed. Run npm run codegen and commit the regenerated file.');
  }
}
console.log('Storefront generated types match the pinned local schema and queries.');
