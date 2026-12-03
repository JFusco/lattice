import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listArtifacts } from '../intake/index.ts';
import { frontendSkills } from '../../adapters/guidance/vercel-skills.ts';
import { runDirectory } from '../../contracts/private.ts';
import { frontendRequirements } from './frontend.ts';
import { privateVocabulary } from './vocabulary.ts';
import { authorities } from './authority.ts';
import { namingCatalog, lookupName, assessRendering } from './catalog.ts';
import type { ModuleSpec } from './model.ts';
import { moduleSchema, checkShape } from './model.ts';

export type Inventory = {
  templates: { id: string; fieldIds: string[] }[];
  renderings?: { id: string; component: string; templateIds: string[]; slots: string[]; capabilities?: string[] }[];
};
export async function currentInventory(run: string): Promise<Inventory | undefined> {
  try {
    return JSON.parse(await readFile(join(runDirectory(run), 'cms-inventory.json'), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}
export async function specificationContext(run: string, provider?: string) {
  if (!provider) {
    try {
      const { loadRun } = await import('../../orchestration/run.ts');
      const { readTarget } = await import('../../adapters/cms/targets.ts');
      const enrollment = await loadRun(run);
      provider = enrollment.mode === 'synthetic' ? 'synthetic' : readTarget(enrollment.target).provider;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return {
    moduleSchema,
    namingCatalog,
    standards: frontendRequirements,
    authorities: authorities(provider),
    officialSkills: await frontendSkills(),
    moduleVocabulary: await privateVocabulary(run),
    inventory: await currentInventory(run),
    artifacts: await listArtifacts(run),
  };
}
export async function validateSpecification(run: string, value: unknown, inventory?: Inventory) {
  if (!checkShape(value)) throw new Error('Invalid module spec: ' + JSON.stringify(checkShape.errors));
  const artifacts = await listArtifacts(run);
  const ids = new Set<string>();
  for (const requirement of value.requirements) {
    if (ids.has(requirement.id)) throw new Error('Duplicate criterion ' + requirement.id);
    ids.add(requirement.id);
    for (const ref of requirement.evidence) {
      const artifact = artifacts.find((a) => a.id === ref.artifactId && a.revision === ref.revision);
      if (!artifact?.evidence.some((row) => row.locator === ref.locator))
        throw new Error('Stale or missing requirement evidence: ' + requirement.id + ' / ' + ref.locator);
    }
  }
  await validateBindings(run, value, inventory);
  return value;
}

export async function validateBindings(run: string, value: Pick<ModuleSpec, 'mapping' | 'fields'>, inventory?: Inventory) {
  inventory ??= await currentInventory(run);
  for (const field of value.fields) {
    if (field.templateId === null && field.fieldId === null) continue;
    if (!inventory?.templates.some((t) => t.id === field.templateId && t.fieldIds.includes(field.fieldId!)))
      throw new Error('Field is outside the verified template: ' + field.name);
  }
  const mapping = value.mapping!;
  if (mapping.decision === 'new' && mapping.renderingId !== null)
    throw new Error('New renderings receive a native ID only after registration');
  if (mapping.decision !== 'new') {
    const rendering = inventory?.renderings?.find(
      (r) => r.id === mapping.renderingId && r.component === mapping.component,
    );
    if (!rendering || value.fields.some((f) => f.templateId && !rendering.templateIds.includes(f.templateId)))
      throw new Error('Reuse decision lacks a matching verified rendering and template');
    const required = lookupName(mapping.component).requiredCapabilities;
    if (mapping.decision === 'reuse' && required.length && assessRendering(required, rendering.capabilities).status !== 'matched')
      throw new Error('Reuse needs verified rendering capabilities for ' + mapping.component);
  }
}

export { publishSpecification, readSpecification } from './store.ts';
