import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const expected = 'd7b8009f7bf5150265151cab7f1094bcf6187caf55b097ca814b1c395b709369';
type Definition = {
  term: string; family: string; role: string; decision: string; capabilities?: string[];
  sourceUrl?: string; acceptance?: string;
};
type Match = {
  term: string; definitions: Definition[]; aliases: { alias: string; mode: string; condition: string }[];
  families: string[]; requiredCapabilities: string[];
};
type Catalog = { schemaVersion: number; definitions: Definition[]; aliases: Match['aliases'] };
const api = require('module-catalog') as { catalog: Catalog; lookup(term: string): Match; normalizeName(term: string): string };
const bytes = readFileSync(require.resolve('module-catalog/catalog'));
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw new Error('Installed module-catalog does not match the approved catalog revision');

export const namingCatalog = { package: 'module-catalog', version: require('module-catalog/package.json').version, revision: expected, ...api.catalog };
export const lookupName = api.lookup;
export const normalizeName = api.normalizeName;
export function assessRendering(required: string[], observed?: string[]) {
  const missing = required.filter((capability) => !observed?.includes(capability));
  return { status: !observed ? 'unverified' : missing.length ? 'missing' : 'matched', missing };
}
