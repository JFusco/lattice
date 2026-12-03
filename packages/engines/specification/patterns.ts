import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { resolveContract } from 'accessibility-standards';
import { authorities } from './authority.ts';
import { privateVocabulary } from './vocabulary.ts';
import type { Inventory } from './index.ts';
const require = createRequire(import.meta.url);
const normalize = (value: string) => value.trim().toLowerCase().replace(/[-_]+/g, ' ');
type Pattern = {
  name: string;
  slug: string;
  file: string;
  aliases: (string | { name: string; context: string })[];
};
export async function mapComponent(run: string, term: string, inventory?: Inventory, provider?: string) {
  const authority = authorities(provider);
  const name = normalize(term);
  const patterns: Pattern[] = authority.patterns.filter((p: Pattern) =>
    [p.name, p.slug, ...p.aliases.map((a) => (typeof a === 'string' ? a : a.name))].some(
      (x) => normalize(x) === name,
    ),
  );
  const privateNaming = await privateVocabulary(run);
  const matches =
    privateNaming?.rows.filter((r) =>
      [r['Source term'], r['Source alias'], r['Preferred family']].some((x) => x && normalize(x) === name),
    ) ?? [];
  const acceptedNames = new Set([name, ...patterns.map((p) => normalize(p.name))]);
  const candidates = inventory?.renderings?.filter((r) => acceptedNames.has(normalize(r.component))) ?? [];
  return {
    term,
    candidates,
    patterns: await Promise.all(
      patterns.map(async (p) => ({
        pattern: p.slug,
        aliases: p.aliases,
        guidance: await readFile(
          join(dirname(require.resolve('ui-design-brain/package.json')), 'skills/ui-design-brain', p.file),
          'utf8',
        ),
      })),
    ),
    vocabularyRows: matches,
    revision: privateNaming?.revision ?? null,
    decision:
      'Check the existing rendering, editable field ownership, content and destination slot before selecting reuse, extend or new.',
  };
}
export async function accessibilityGuidance(id: string) {
  return resolveContract(id);
}
