import { randomUUID } from 'node:crypto';
import { link, lstat, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { safeId } from '../../contracts/private.ts';
import type { FieldAuthoring, ModuleSpec } from '../../engines/specification/model.ts';

const template = new URL('./templates/specification/Specification.tsx', import.meta.url);
const authoringSources: Record<FieldAuthoring['source'], string> = {
  'starter-contract': 'Starter contract',
  'functional-specification': 'Functional specification',
  proposed: 'Proposed',
};

export function specificationData(spec: ModuleSpec, revision: string) {
  return {
    name: spec.name,
    revision,
    overview: spec.overview,
    sections: spec.sections?.map(({ id, heading, behavior }) => ({ id, heading, behavior })),
    mapping: spec.mapping && { decision: spec.mapping.decision, reason: spec.mapping.reason },
    fields: spec.fields.map(({ name, authoring }) => ({
      name,
      type: authoring?.type,
      required: authoring?.required,
      source: authoring && authoringSources[authoring.source],
      recommendedMaxCharacters: authoring?.recommendedMaxCharacters,
    })),
    checks: spec.checks,
    criteria: spec.requirements.map(({ id, behavior, verification, category, sectionId }) => ({
      category, sectionId,
      id,
      behavior,
      verification: verification ?? ['vitest'],
    })),
  };
}

export async function buildStorybookWithSpecification(
  directory: string,
  input: { moduleId: string; revision: string; spec: ModuleSpec; storyPath: string },
  build: () => Promise<void>,
) {
  const root = await realpath(directory);
  const parent = await realpath(join(root, dirname(input.storyPath)));
  const location = relative(root, parent);
  if (isAbsolute(location) || location === '..' || location.startsWith('..' + sep))
    throw new Error('Specification story directory leaves the reviewed starter');

  const moduleId = safeId(input.moduleId).toLowerCase().replaceAll('_', '-');
  const id = 'lattice-specification-' + moduleId;
  const filename = join(parent, id + '.stories.tsx');
  const importPath = './' + relative(root, filename).split(sep).join('/');
  const data = specificationData(input.spec, input.revision);
  const title = 'Modules/' + input.spec.name.replaceAll('/', ' ').trim().replace(/\s+/g, ' ') + '/Specification';
  const source = [
    await readFile(template, 'utf8'),
    'const specification: SpecificationData = ' + JSON.stringify(data) + ';',
    'export default { title: ' + JSON.stringify(title) + ', id: ' + JSON.stringify(id) + ", includeStories: ['Specification'] };",
    "export const Specification = { render: () => <SpecificationView data={specification} /> };",
  ].join('\n') + '\n';

  const temporary = filename + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, source, { mode: 0o600, flag: 'wx' });
  try {
    try {
      await link(temporary, filename);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== 'EEXIST' ||
        !(await lstat(filename)).isFile() ||
        (await readFile(filename, 'utf8')) !== source
      )
        throw error;
      // Resume a build interrupted after it published this identical temporary story.
    }
  } finally {
    await rm(temporary);
  }

  try {
    await build();
    const index = JSON.parse(await readFile(join(root, 'storybook-static', 'index.json'), 'utf8'));
    if (index.entries[id + '--specification']?.importPath !== importPath)
      throw new Error('Storybook must include the generated specification story at ' + importPath);
  } finally {
    await rm(filename);
  }
}
