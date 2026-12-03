import { lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { compileContract } from '../../contracts/validate.ts';
import { checkOwnedPath } from '../agents/candidate.ts';
import { digest } from '../../contracts/agents/index.ts';
import type { ModuleSpec } from '../../engines/specification/model.ts';
import { specificationData } from './specification.ts';
import type { StorybookDesignCheck } from './design-check.ts';

type Example = { id: string; title: string; source: string; exportName: string; name?: string };
type Check = number | { index: number; from: string; until?: string };
type Module = Example & { model: string; checks: Check[]; criteria: string[] };
export type StorybookCatalog = {
  title: string;
  examples: Example[];
  modules: Module[];
  bindings: { source: string; models: string; characterMaxima?: string };
  designChecks?: StorybookDesignCheck[];
};
const text = { type: 'string', minLength: 1 };
const id = { ...text, pattern: '^[a-z][a-z0-9-]*$' };
const identifier = { ...text, pattern: '^[A-Za-z_$][A-Za-z0-9_$]*$' };
const example = { id, title: text, source: text, exportName: identifier, name: text };
const exampleKeys = ['id', 'title', 'source', 'exportName'];
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: 'object', additionalProperties: false, properties, required });
const index = { type: 'integer', minimum: 0 };
const valid = compileContract(object({
  title: text,
  examples: { type: 'array', minItems: 1, items: object(example, exampleKeys) },
  modules: { type: 'array', minItems: 1, items: object({ ...example, model: text,
    checks: { type: 'array', minItems: 1, uniqueItems: true,
      items: { oneOf: [index, object({ index, from: text, until: text }, ['index', 'from'])] } },
    criteria: { type: 'array', minItems: 1, uniqueItems: true, items: text },
  }, [...exampleKeys, 'model', 'checks', 'criteria']) },
  bindings: object({ source: text, models: identifier, characterMaxima: identifier }, ['source', 'models']),
  designChecks: { type: 'array', minItems: 1, items: object({
    story: id,
    viewport: object({ width: { type: 'integer', minimum: 1 }, height: { type: 'integer', minimum: 1 } }),
    source: object({ id: text, revision: text, locator: text }),
    selector: text, state: { enum: ['hover', 'focus'] }, reducedMotion: { type: 'boolean' },
    css: { type: 'object', minProperties: 1, additionalProperties: text },
  }, ['story', 'viewport', 'source', 'selector', 'css']) },
}, ['title', 'examples', 'modules', 'bindings']));
const q = JSON.stringify;
const renderer = new URL('./templates/specification/Specification.tsx', import.meta.url);
const definitions = new URL('./templates/specification/ContentTypes.tsx', import.meta.url);

function scopeCheck(checks: string[], ref: Check, moduleId: string) {
  const check = checks[typeof ref === 'number' ? ref : ref.index];
  if (check === undefined) throw new Error('Unknown check for ' + moduleId);
  if (typeof ref === 'number') return check;
  const start = check.indexOf(ref.from);
  const end = ref.until ? check.indexOf(ref.until, start + ref.from.length) : check.length;
  if (start < 0 || end <= start) throw new Error('Check excerpt is outside the specification for ' + moduleId);
  return check.slice(start, end).trim();
}

export async function buildStorybookCatalog(
  directory: string,
  input: { catalog: unknown; spec: ModuleSpec; revision: string; specId: string },
  build: (configDir: string) => Promise<void>,
) {
  if (!valid(input.catalog)) throw new Error('Invalid Storybook catalog: ' + JSON.stringify(valid.errors));
  const catalog = input.catalog as StorybookCatalog;
  if (!/^[a-z][a-z0-9-]*$/.test(input.specId)) throw new Error('Invalid catalog specification ID');
  const root = await realpath(directory);
  const config = join(root, '.lattice-storybook-' + digest([catalog, input.revision]).slice(0, 16));
  const expected = new Set([input.specId + '--specification']);
  const base = specificationData(input.spec, input.revision);
  const domain = new Set(['Styleguide', 'Primitives', 'Components', 'Templates']);
  const owner = new Set([input.specId]);
  const add = (id: string) => {
    if (owner.has(id)) throw new Error('Duplicate catalog ID ' + id);
    owner.add(id);
  };
  async function importFrom(path: string) {
    checkOwnedPath(path);
    const source = await realpath(join(root, path));
    const location = relative(root, source);
    if (isAbsolute(location) || location === '..' || location.startsWith('..' + sep) || !(await lstat(source)).isFile())
      throw new Error('Catalog source leaves the reviewed starter');
    return q(relative(config, source).split(sep).join('/'));
  }
  async function write(name: string, code: string) {
    await writeFile(join(config, name), code + '\n', { mode: 0o600, flag: 'wx' });
  }
  await mkdir(config, { mode: 0o700 });
  try {
    await write('main.ts', `import base from ${await importFrom('.storybook/main.ts')};\nexport default { ...base, stories: ['./*.stories.tsx'] };`);
    await write('preview.ts', `export { default } from ${await importFrom('.storybook/preview.ts')};`);
    await write('Specification.tsx', await readFile(renderer, 'utf8'));
    await write('ContentTypes.tsx', await readFile(definitions, 'utf8'));
    const moduleName = await importFrom(catalog.bindings.source);
    for (const item of catalog.examples) {
      add(item.id);
      if (!domain.has(item.title.split('/')[0])) throw new Error('Unexpected story group ' + item.title);
      const tail = item.title.split('/').at(-1)!;
      const key = item.exportName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
      await write(item.id + '.stories.tsx', [
        `import originalMeta, { ${item.exportName} as Original } from ${await importFrom(item.source)};`,
        `export default { ...originalMeta, title: ${q(item.title)}, id: ${q(item.id)}, includeStories: [${q(item.exportName)}], excludeStories: [] };`,
        `export const ${item.exportName} = { ...Original, name: ${q(item.name ?? tail)} };`,
      ].join('\n'));
      expected.add(item.id + '--' + key);
    }
    for (const item of catalog.modules) {
      add(item.id);
      if (item.title.includes('/')) throw new Error('Module title must be a single name');
      const checks = item.checks.map((ref) => scopeCheck(base.checks, ref, item.id));
      const criteria = item.criteria.map((id) => {
        const criterion = base.criteria.find((candidate) => candidate.id === id);
        if (!criterion) throw new Error('Unknown acceptance criterion ' + id);
        return criterion;
      });
      await write(item.id + '.stories.tsx', [
        "import React from 'react';",
        `import originalMeta, { ${item.exportName} as Original } from ${await importFrom(item.source)};`,
        `import * as binding from ${moduleName};`,
        "import { SpecificationView } from './Specification';",
        "import { ContentTypesView } from './ContentTypes';",
        `export default { ...originalMeta, title: ${q('Modules/' + item.title)}, id: ${q(item.id)}, includeStories: ['Preview', 'Specification', 'ContentTypes'], excludeStories: [] };`,
        "export const Preview = { ...Original, name: 'Preview' };",
        `export const Specification = { render: () => <SpecificationView data={${q({ name: item.title, revision: input.revision, checks, criteria, fields: [] })}} parentStory={${q(input.specId + '--specification')}} /> };`,
        `export const ContentTypes = { name: 'Content Types & CMS Bindings', render: () => <ContentTypesView name={${q(item.title)}} modelKey={${q(item.model)}} model={binding.${catalog.bindings.models}[${q(item.model)}]} maxima={${catalog.bindings.characterMaxima ? `binding.${catalog.bindings.characterMaxima}` : '{}'}} /> };`,
      ].join('\n'));
      for (const name of ['preview', 'specification', 'content-types']) expected.add(item.id + '--' + name);
    }
    await write(input.specId + '.stories.tsx', [
      "import React from 'react';",
      "import { SpecificationView } from './Specification';",
      `export default { title: ${q('Templates/' + catalog.title)}, id: ${q(input.specId)} };`,
      `export const Specification = { render: () => <SpecificationView data={${q({ ...base, fields: [] })}} /> };`,
    ].join('\n'));
    await build(config);
    const index = JSON.parse(await readFile(join(root, 'storybook-static', 'index.json'), 'utf8'));
    const actual = Object.keys(index.entries);
    if (actual.length !== expected.size || actual.some((key) => !expected.has(key)))
      throw new Error('Storybook did not index the declared module catalog exactly');
    if (catalog.designChecks) {
      if (catalog.designChecks.some((check) => !expected.has(check.story)))
        throw new Error('Design check names a story outside the catalog');
      const { checkBuiltStorybookDesign } = await import('./design-check.ts');
      const results = await checkBuiltStorybookDesign(join(root, 'storybook-static'), catalog.designChecks);
      const failures = results.filter((result) => result.status === 'failed');
      if (failures.length) throw new Error('Storybook design checks failed: ' + JSON.stringify(failures));
      return results;
    }
  } finally {
    await rm(config, { recursive: true, force: true });
  }
}
