import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { storyNameFromExport, toId } from 'storybook/internal/csf';
import { readCsf } from 'storybook/internal/csf-tools';
import { compileContract } from '../../contracts/validate.ts';
import { checkOwnedPath } from '../agents/candidate.ts';
import type { DocumentSource } from './module-document.ts';
import { hasStructuredDocument, moduleDocument, templateDocument } from './module-document.ts';
import type { ModuleSpec } from '../../engines/specification/model.ts';
import { specificationData } from './specification.ts';
import type { StorybookDesignCheck } from './design-check.ts';

type Example = { id: string; title: string; source: string; exportName: string; name?: string };
type Check = number | { index: number; from: string; until?: string };
type Module = Example & { model: string } & (
  | { specification: string; checks?: Check[]; criteria?: string[] }
  | { specification?: undefined; checks: Check[]; criteria: string[] }
);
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
  modules: { type: 'array', minItems: 1, items: object({ ...example, model: text, specification: { ...text, pattern: '\\.json$' },
    checks: { type: 'array', minItems: 1, uniqueItems: true,
      items: { oneOf: [index, object({ index, from: text, until: text }, ['index', 'from'])] } },
    criteria: { type: 'array', minItems: 1, uniqueItems: true, items: text },
  }, [...exampleKeys, 'model']) },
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
const groups = ['Styleguide', 'Primitives', 'Components', 'Modules', 'Templates'];
const renderer = new URL('./templates/specification/Specification.tsx', import.meta.url);
const definitions = new URL('./templates/specification/ContentTypes.tsx', import.meta.url);
const preserveRender = "...(typeof Original === 'function' ? { render: Original } : {})";

type IndexEntry = { type: string; id: string; importPath: string; name: string; title: string };

function within(parent: string, path: string) {
  const location = relative(parent, path);
  return location !== '' && location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location);
}

function scopeCheck(checks: string[], ref: Check, moduleId: string) {
  const check = checks[typeof ref === 'number' ? ref : ref.index];
  if (check === undefined) throw new Error('Unknown check for ' + moduleId);
  if (typeof ref === 'number') return check;
  const start = check.indexOf(ref.from);
  const end = ref.until ? check.indexOf(ref.until, start + ref.from.length) : check.length;
  if (start < 0 || end <= start) throw new Error('Check excerpt is outside the specification for ' + moduleId);
  return check.slice(start, end).trim();
}

export function parseStorybookCatalog(value: unknown): StorybookCatalog {
  if (!valid(value)) throw new Error('Invalid Storybook catalog: ' + JSON.stringify(valid.errors));
  const catalog = value as StorybookCatalog;
  for (const module of catalog.modules) {
    if (!module.specification && (!module.checks || !module.criteria))
      throw new Error('Missing module specification or legacy check and criterion references for ' + module.id);
  }
  return catalog;
}

export async function buildStorybookCatalog(
  directory: string,
  input: { catalog: unknown; reviewedPaths: ReadonlySet<string>; spec: ModuleSpec; revision: string; specId: string; specificationSources?: readonly DocumentSource[]; verifyDesignSources?: (checks: readonly StorybookDesignCheck[]) => void },
  build: (configDir: string) => Promise<void>,
) {
  const catalog = parseStorybookCatalog(input.catalog);
  input.verifyDesignSources?.(catalog.designChecks ?? []);
  if (!/^[a-z][a-z0-9-]*$/.test(input.specId)) throw new Error('Invalid catalog specification ID');
  const template = 'Templates/' + catalog.title;
  if (!catalog.examples.some((item) => item.title === template))
    throw new Error('Catalog needs a preview for ' + template);
  const root = await realpath(directory);
  const base = specificationData(input.spec, input.revision);
  const domain = new Set(['Styleguide', 'Primitives', 'Components', 'Templates']);
  const owner = new Set([toId(input.specId)]);
  const documentPaths = new Set<string>();
  const expected = new Map<string, string>();
  const wrappers = new Map<string, string>();
  const sharedStory = toId(input.specId, 'Specification');
  const add = (id: string) => {
    const key = toId(id);
    if (owner.has(key)) throw new Error('Duplicate catalog ID ' + id);
    owner.add(key);
  };
  async function reviewedSource(path: string) {
    checkOwnedPath(path);
    if (!input.reviewedPaths.has(path)) throw new Error('Catalog source leaves the reviewed starter');
    const source = await realpath(join(root, path));
    const location = relative(root, source).split(sep).join('/');
    if (!within(root, source) || !input.reviewedPaths.has(location) || !(await lstat(source)).isFile())
      throw new Error('Catalog source leaves the reviewed starter');
    return source;
  }
  const config = await mkdtemp(join(root, '.lattice-storybook-'));
  const importPath = (source: string) => q(relative(config, source).split(sep).join('/'));
  async function originalStory(item: Example) {
    const source = await reviewedSource(item.source);
    const csf = (await readCsf(source, { makeTitle: (title) => title ?? item.title })).parse();
    const story = csf.indexInputs.find((entry) =>
      entry.type === 'story' && entry.exportName === item.exportName && entry.subtype === 'story');
    if (!story) throw new Error('Catalog export is not a CSF story: ' + item.source + '#' + item.exportName);
    const metaTags = csf.meta?.tags ?? [];
    const storyTags = story.tags?.slice(metaTags.length) ?? [];
    return { source: importPath(source), name: story.name, metaTags, storyTags };
  }
  function expectStories(id: string, ...exports: string[]) {
    const path = './' + relative(root, join(config, id + '.stories.tsx')).split(sep).join('/');
    wrappers.set(path, id);
    for (const name of exports) expected.set(toId(id, storyNameFromExport(name)), path);
  }
  async function write(name: string, code: string) {
    await writeFile(join(config, name), code + '\n', { mode: 0o600, flag: 'wx' });
  }
  try {
    await write('main.ts', `import base from ${importPath(await reviewedSource('.storybook/main.ts'))};\nexport default { ...base, stories: ['./*.stories.tsx'] };`);
    await write('preview.ts', [
      `import base from ${importPath(await reviewedSource('.storybook/preview.ts'))};`,
      'export default { ...base, parameters: { ...base.parameters, options: { ...base.parameters?.options,',
      `storySort: { order: ${q(groups)} },`,
      '} } };',
    ].join('\n'));
    await write('Specification.tsx', await readFile(renderer, 'utf8'));
    await write('ModuleDocument.tsx', await readFile(new URL('./templates/specification/ModuleDocument.tsx', import.meta.url), 'utf8'));
    await write('ContentTypes.tsx', await readFile(definitions, 'utf8'));
    const moduleName = importPath(await reviewedSource(catalog.bindings.source));
    for (const item of catalog.examples) {
      add(item.id);
      if (!domain.has(item.title.split('/')[0])) throw new Error('Unexpected story group ' + item.title);
      const { source, name, metaTags, storyTags } = await originalStory(item);
      await write(item.id + '.stories.tsx', [
        `import originalMeta, { ${item.exportName} as Original } from ${source};`,
        `export default { ...originalMeta, title: ${q(item.title)}, id: ${q(item.id)}, tags: ${q(metaTags)}, includeStories: [${q(item.exportName)}], excludeStories: [] };`,
        `export const ${item.exportName} = { ...Original, ${preserveRender}, name: ${q(item.name ?? name ?? storyNameFromExport(item.exportName))}, tags: ${q(storyTags)} };`,
      ].join('\n'));
      expectStories(item.id, item.exportName);
    }
    for (const item of catalog.modules) {
      add(item.id);
      if (item.title.includes('/')) throw new Error('Module title must be a single name');
      let documentStories: string[];
      const exports = ['Preview', 'Specification'];
      if (item.specification !== undefined) {
        const path = await reviewedSource(item.specification);
        if (documentPaths.has(path)) throw new Error('A module specification must have one catalog owner');
        documentPaths.add(path);
        const data = moduleDocument(JSON.parse(await readFile(path, 'utf8')), item.title, input.specificationSources ?? []);
        const links = { specification: toId(item.id, 'Specification'), criteria: toId(item.id, 'Acceptance Criteria'), fields: toId(item.id, 'Content Types') };
        documentStories = [
          `const documentProps = { data: ${q(data)}, links: ${q(links)}, usedBy: ${q(catalog.title)} };`,
          "export const Specification = { render: () => <ModuleDocument {...documentProps} view='specification' /> };",
          "export const AcceptanceCriteria = { name: 'Acceptance Criteria', render: () => <ModuleDocument {...documentProps} view='criteria' /> };",
        ];
        exports.push('AcceptanceCriteria');
      } else {
        const checks = item.checks.map((ref) => scopeCheck(base.checks, ref, item.id));
        const criteria = item.criteria.map((id) => {
          const criterion = base.criteria.find((candidate) => candidate.id === id);
          if (!criterion) throw new Error('Unknown acceptance criterion ' + id);
          return criterion;
        });
        const sections = base.sections?.filter(section => criteria.some(c => c.sectionId === section.id));
        const data = { name: item.title, revision: input.revision, sections, checks, criteria, fields: [] };
        documentStories = [`export const Specification = { render: () => <SpecificationView data={${q(data)}} parentStory={${q(sharedStory)}} /> };`];
      }
      exports.push('ContentTypes');
      const { source, metaTags, storyTags } = await originalStory(item);
      await write(item.id + '.stories.tsx', [
        "import React from 'react';",
        `import originalMeta, { ${item.exportName} as Original } from ${source};`,
        `import * as binding from ${moduleName};`,
        "import { SpecificationView } from './Specification';",
        "import { ModuleDocument } from './ModuleDocument';",
        "import { ContentTypesView } from './ContentTypes';",
        `export default { ...originalMeta, title: ${q('Modules/' + item.title)}, id: ${q(item.id)}, tags: ${q(metaTags)}, includeStories: ${q(exports)}, excludeStories: [] };`,
        `export const Preview = { ...Original, ${preserveRender}, name: 'Preview', tags: ${q(storyTags)} };`,
        ...documentStories,
        `export const ContentTypes = { name: 'Content Types & CMS Bindings', render: () => <ContentTypesView name={${q(item.title)}} modelKey={${q(item.model)}} model={binding.${catalog.bindings.models}[${q(item.model)}]} maxima={${catalog.bindings.characterMaxima ? `binding.${catalog.bindings.characterMaxima}` : '{}'}} /> };`,
      ].join('\n'));
      expectStories(item.id, ...exports);
    }
    if (hasStructuredDocument(input.spec)) {
      const data = templateDocument(input.spec, input.revision, input.specificationSources ?? []);
      const links = { specification: sharedStory, criteria: toId(input.specId, 'Acceptance Criteria') };
      const moduleFields = catalog.modules.map(item => ({ name: item.title, id: toId(item.id, 'Content Types') }));
      await write(input.specId + '.stories.tsx', [
        "import React from 'react';",
        "import { ModuleDocument } from './ModuleDocument';",
        `const documentProps = { data: ${q(data)}, links: ${q(links)}, moduleFields: ${q(moduleFields)} };`,
        `export default { title: ${q(template)}, id: ${q(input.specId)} };`,
        "export const Specification = { render: () => <ModuleDocument {...documentProps} view='specification' /> };",
        "export const AcceptanceCriteria = { name: 'Acceptance Criteria', render: () => <ModuleDocument {...documentProps} view='criteria' /> };",
      ].join('\n'));
      expectStories(input.specId, 'Specification', 'AcceptanceCriteria');
    } else {
      const templateData = catalog.modules.every(item => item.specification) ? { ...base, fields: [] } : base;
      await write(input.specId + '.stories.tsx', [
        "import React from 'react';",
        "import { SpecificationView } from './Specification';",
        `export default { title: ${q(template)}, id: ${q(input.specId)} };`,
        `export const Specification = { render: () => <SpecificationView data={${q(templateData)}} /> };`,
      ].join('\n'));
      expectStories(input.specId, 'Specification');
    }
    await build(config);
    const storybookDir = await realpath(join(root, 'storybook-static'));
    if (!within(root, storybookDir) || !(await lstat(storybookDir)).isDirectory())
      throw new Error('Storybook output leaves the reviewed starter');
    const indexFile = await realpath(join(storybookDir, 'index.json'));
    if (!within(storybookDir, indexFile) || !(await lstat(indexFile)).isFile())
      throw new Error('Storybook index leaves the approved output directory');
    const indexSource = await readFile(indexFile, 'utf8');
    const { entries }: { entries: Record<string, IndexEntry> } = JSON.parse(indexSource);
    const missing = new Set(expected.keys());
    const docsWrappers = new Set<string>();
    for (const [key, entry] of Object.entries(entries)) {
      if (entry?.type === 'story' && entry.id === key && expected.get(key) === entry.importPath && missing.delete(key))
        continue;
      const wrapper = wrappers.get(entry?.importPath);
      if (entry?.type === 'docs' && wrapper && typeof entry.name === 'string' &&
          entry.id === key && key === toId(wrapper, entry.name) && !docsWrappers.has(entry.importPath)) {
        docsWrappers.add(entry.importPath);
        continue;
      }
      throw new Error('Storybook did not index the declared module catalog exactly');
    }
    if (missing.size) throw new Error('Storybook did not index the declared module catalog exactly');
    if (catalog.designChecks?.some((check) => !expected.has(check.story)))
      throw new Error('Design check names a story outside the catalog');
    const { checkBuiltStorybookDesign } = await import('./design-check.ts');
    const bindingStories = new Set(catalog.modules.map((item) => toId(item.id, 'Content Types')));
    const renderChecks = [...expected.keys()].map((id) => ({ id, binding: bindingStories.has(id) }));
    const fingerprint = input.verifyDesignSources
      ? await (await import('./preview-artifact.ts')).storybookFingerprint(storybookDir) : undefined;
    const results = await checkBuiltStorybookDesign(storybookDir, catalog.designChecks ?? [], renderChecks);
    const failures = results.filter((result) => result.status === 'failed');
    if (failures.length) throw new Error('Storybook design checks failed: ' + JSON.stringify(failures));
    return { storybookDir, indexSource, storybookFingerprint: fingerprint, renderedStories: renderChecks.map(({ id }) => id), designChecks: catalog.designChecks && results };
  } finally {
    await rm(config, { recursive: true, force: true });
  }
}
