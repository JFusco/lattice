import assert from 'node:assert/strict';
import { test } from 'node:test';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStorybookCatalog } from './catalog.ts';
import type { ModuleSpec } from '../../engines/specification/model.ts';

test('the catalog keeps each module preview, scoped specification and binding together', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'lattice-story-catalog-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.storybook'));
  await mkdir(join(root, 'storybook-static'));
  await writeFile(join(root, '.storybook/main.ts'), 'export default {};');
  await writeFile(join(root, '.storybook/preview.ts'), 'export default {};');
  await writeFile(join(root, 'examples.tsx'), "export default { parameters: { layout: 'fullscreen' } }; export const FullPage = {}; export const Intro = {};");
  await writeFile(join(root, 'bindings.ts'), 'export const cms = { Intro: { placement: "intro", fields: {} } };');
  const spec: ModuleSpec = {
    name: 'Welcome page', fields: [], checks: ['Intro: Render the headline. Footer: Render links.'],
    requirements: [{ id: 'AC-1', behavior: 'Display heading', evidence: [{ artifactId: 'brief', revision: '1', locator: 'line:1' }] }],
  };
  const catalog = {
    title: 'Welcome page', bindings: { source: 'bindings.ts', models: 'cms' },
    examples: [{ id: 'templates-welcome', title: 'Templates/Welcome page', source: 'examples.tsx', exportName: 'FullPage' }],
    modules: [{ id: 'modules-intro', title: 'Introduction', source: 'examples.tsx', exportName: 'Intro', model: 'Intro',
      criteria: ['AC-1'], checks: [{ index: 0, from: 'Intro:', until: 'Footer:' }] }],
  };
  const input = { catalog, spec, revision: 'r1', specId: 'lattice-specification-welcome' };
  let config;
  await buildStorybookCatalog(root, input, async (directory) => {
    config = directory;
    const story = await readFile(join(directory, 'modules-intro.stories.tsx'), 'utf8');
    assert.match(story, /title: "Modules\/Introduction"/);
    assert.match(story, /export default \{ \.\.\.originalMeta/);
    assert.match(story, /Intro: Render the headline\./);
    assert.doesNotMatch(story, /Render links/);
    assert.match(story, /binding\.cms\["Intro"\]/);
    const entries = ['templates-welcome--full-page', 'modules-intro--preview', 'modules-intro--specification',
      'modules-intro--content-types', 'lattice-specification-welcome--specification'];
    await writeFile(join(root, 'storybook-static/index.json'), JSON.stringify({ entries: Object.fromEntries(entries.map(id=>[id,{}])) }));
  });
  assert.ok(config);
  await assert.rejects(access(config), { code: 'ENOENT' });
  await assert.rejects(buildStorybookCatalog(root, { ...input, catalog: {
    ...catalog, modules: [{ ...catalog.modules[0], checks: [{ index: 0, from: 'Unrecorded heading' }] }],
  } }, async () => assert.fail('Invalid catalog must stop before build')), /outside the specification/);
});
