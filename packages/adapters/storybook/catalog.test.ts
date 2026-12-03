import assert from 'node:assert/strict';
import { test } from 'node:test';
import { access, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { buildStorybookCatalog } from './catalog.ts';
import { digest } from '../../contracts/agents/index.ts';
import type { ModuleSpec } from '../../engines/specification/model.ts';

test('the catalog keeps each module preview, scoped specification and binding together', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'lattice-story-catalog-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'starter');
  await mkdir(root);
  await mkdir(join(root, '.storybook'));
  await mkdir(join(root, 'storybook-static'));
  await writeFile(join(root, '.storybook/main.ts'), 'export default {};');
  await writeFile(join(root, '.storybook/preview.ts'), 'export default {};');
  await writeFile(join(root, 'examples.tsx'), [
    "export default { excludeStories: /^helper/, parameters: { layout: 'fullscreen' } };",
    'export const HTMLBlock = {}; export const Intro = {}; export const helper = {};',
  ].join('\n'));
  await writeFile(join(root, 'bindings.ts'), 'export const cms = { Intro: { placement: "intro", fields: {} } };');
  const spec: ModuleSpec = {
    name: 'Welcome page', checks: ['Intro: Render the headline. Footer: Render links.'],
    fields: [{
      name: 'Heading', templateId: 'private-template', fieldId: 'private-field',
      authoring: { source: 'functional-specification', type: 'Text', required: true },
    }],
    requirements: [{ id: 'AC-1', behavior: 'Display heading', evidence: [{ artifactId: 'brief', revision: '1', locator: 'line:1' }] }],
  };
  const catalog = {
    title: 'Welcome page', bindings: { source: 'bindings.ts', models: 'cms' },
    examples: [{ id: 'templates-welcome', title: 'Templates/Welcome page', source: 'examples.tsx', exportName: 'HTMLBlock' }],
    modules: [{ id: 'modules-intro', title: 'Introduction', source: 'examples.tsx', exportName: 'Intro', model: 'Intro',
      criteria: ['AC-1'], checks: [{ index: 0, from: 'Intro:', until: 'Footer:' }] }],
  };
  const reviewedPaths = new Set(['.storybook/main.ts', '.storybook/preview.ts', 'examples.tsx', 'bindings.ts']);
  const input = { catalog, reviewedPaths, spec, revision: 'r1', specId: 'lattice-specification-welcome' };
  const retry = join(root, '.lattice-storybook-' + digest([catalog, input.revision]).slice(0, 16));
  await mkdir(retry);
  await writeFile(join(retry, 'sentinel'), 'prior build');
  const output = join(root, 'storybook-static');
  const indexPath = join(output, 'index.json');
  async function emitIndex(directory: string, previewFile = 'modules-intro', extraStory = false) {
    const files = {
      'templates-welcome--html-block': 'templates-welcome',
      'modules-intro--preview': previewFile,
      'modules-intro--specification': 'modules-intro',
      'modules-intro--content-types': 'modules-intro',
      'lattice-specification-welcome--specification': 'lattice-specification-welcome',
      ...(extraStory && { 'templates-welcome--unrelated': 'templates-welcome' }),
    };
    const entries = Object.fromEntries(Object.entries(files).map(([id, file]) =>
      [id, { type: 'story', id, importPath: './' + basename(directory) + '/' + file + '.stories.tsx' }],
    ));
    await writeFile(indexPath, JSON.stringify({ entries }));
  }
  const beforeBuild = async () => assert.fail('Invalid catalog must stop before build');
  const withExample = (example: Partial<typeof catalog.examples[number]>) =>
    ({ ...input, catalog: { ...catalog, examples: [{ ...catalog.examples[0], ...example }] } });
  await t.test('rejects missing template previews, excluded exports and unreviewed files before building', async () => {
    await assert.rejects(buildStorybookCatalog(root, withExample({ title: 'Components/Welcome page' }), beforeBuild), /needs a preview/);
    await assert.rejects(buildStorybookCatalog(root, withExample({ exportName: 'helper' }), beforeBuild), /not a CSF story/);
    await assert.rejects(buildStorybookCatalog(root, { ...input, catalog: {
      ...catalog, modules: [{ ...catalog.modules[0], checks: [{ index: 0, from: 'Unrecorded heading' }] }],
    } }, beforeBuild), /outside the specification/);
    const custom = { ...catalog.modules[0], specification: 'intro.json' };
    const documentInput = { ...input, catalog: { ...catalog, modules: [custom] } };
    await assert.rejects(buildStorybookCatalog(root, documentInput, beforeBuild), /leaves the reviewed starter/);
    await mkdir(join(root, 'node_modules'));
    await writeFile(join(root, 'node_modules/untracked.tsx'), 'export default {}; export const HTMLBlock = {};');
    await symlink('examples.tsx', join(root, 'alias.tsx'));
    await symlink('node_modules/untracked.tsx', join(root, 'tracked-link.tsx'));
    for (const source of ['node_modules/untracked.tsx', 'alias.tsx', 'tracked-link.tsx'])
      await assert.rejects(buildStorybookCatalog(root, {
        ...withExample({ source }), reviewedPaths: new Set([...reviewedPaths, 'tracked-link.tsx']),
      }, beforeBuild), /Catalog source leaves the reviewed starter/);
  });
  await t.test('rejects unrelated index entries and output paths outside the starter', async () => {
    await assert.rejects(buildStorybookCatalog(root, input, (directory) => emitIndex(directory, 'templates-welcome')),
      /did not index the declared module catalog exactly/);
    await assert.rejects(buildStorybookCatalog(root, input, (directory) => emitIndex(directory, 'modules-intro', true)),
      /did not index the declared module catalog exactly/);
    const externalOutput = join(fixture, 'external-output');
    await rename(output, externalOutput);
    await symlink(externalOutput, output, 'dir');
    await assert.rejects(buildStorybookCatalog(root, input, async () => {}), /output leaves the reviewed starter/);
    await rm(output);
    await mkdir(output);
    await symlink(join(externalOutput, 'index.json'), indexPath);
    await assert.rejects(buildStorybookCatalog(root, input, async () => {}), /index leaves the approved output directory/);
    await rm(indexPath);
  });

  let config: string | undefined;
  const built = buildStorybookCatalog(root, input, async (directory) => {
    config = directory;
    const preview = await readFile(join(directory, 'preview.ts'), 'utf8');
    assert.match(preview, /storySort: \{ order: \["Styleguide","Primitives","Components","Modules","Templates"\]/);
    const story = await readFile(join(directory, 'modules-intro.stories.tsx'), 'utf8');
    assert.match(story, /title: "Modules\/Introduction"/);
    assert.match(story, /export default \{ \.\.\.originalMeta/);
    assert.match(story, /Intro: Render the headline\./);
    assert.doesNotMatch(story, /Render links/);
    assert.match(story, /binding\.cms\["Intro"\]/);
    const shared = await readFile(join(directory, input.specId + '.stories.tsx'), 'utf8');
    assert.match(shared, /"fields":\[\{"name":"Heading","type":"Text","required":true,"source":"Functional specification"\}\]/);
    assert.doesNotMatch(shared, /private-template|private-field/);
    await emitIndex(directory);
    await writeFile(join(output, 'iframe.html'), `<!doctype html>
<div role="region" aria-label="Field bindings table">Bindings</div>
<script>
  window.__STORYBOOK_ADDONS_CHANNEL__ = {
    on(event, listener) {
      if (event === 'storyFinished') queueMicrotask(() => listener({
        storyId: new URLSearchParams(location.search).get('id'), status: 'success'
      }));
    }
  };
</script>`);
  });
  try {
    await built;
  } finally {
    if (config) await assert.rejects(access(config), { code: 'ENOENT' });
    assert.equal(await readFile(join(retry, 'sentinel'), 'utf8'), 'prior build');
  }
  assert.ok(config);
});
