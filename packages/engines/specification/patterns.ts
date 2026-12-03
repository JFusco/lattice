import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { resolveContract } from 'accessibility-standards';
import { authorities } from './authority.ts';
import { privateVocabulary } from './vocabulary.ts';
import type { Inventory } from './index.ts';
import { normalizeName as normalize, lookupName, assessRendering, namingCatalog } from './catalog.ts';

const require = createRequire(import.meta.url);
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
  const match = lookupName(term);
  const known = match.definitions.length || match.aliases.length;
  const names = [...match.families, ...patterns.map((pattern) => pattern.name)];
  if (!known && !names.length) names.push(term);
  const acceptedNames = new Set(names.map(normalize));
  const candidates = inventory?.renderings?.filter((r) => acceptedNames.has(normalize(r.component))) ?? [];
  return {
    term,
    candidates,
    catalogMatch: match,
    capabilityChecks: match.requiredCapabilities.length ? candidates.map((r) => ({
      renderingId: r.id, ...assessRendering(match.requiredCapabilities, r.capabilities),
    })) : [],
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
    vocabularyRows: privateNaming?.rows.filter((row) => [row['Source term'], row['Source alias'], row['Preferred family']]
      .some((value) => value && normalize(value) === name)) ?? [],
    revision: namingCatalog.revision,
    decision:
      'Check the existing rendering, editable field ownership, content and destination slot before selecting reuse, extend or new.',
  };
}
export async function accessibilityGuidance(id: string) {
  return resolveContract(id);
}
