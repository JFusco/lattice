import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { generateSyntheticStarter } from './generate.ts';
import { createLayoutReviewServer } from './worker.ts';
import { buildStorybookWithSpecification } from './specification.ts';
import { buildStorybookCatalog } from './catalog.ts';
import { checkBuiltStorybookDesign } from './design-check.ts';
import { runBrowserAcceptance } from './acceptance.ts';
import type { StorybookDesignCheck } from './design-check.ts';
import { streamStorybookFile } from './assets.ts';
import { initialDraft, validateLayout } from '../../engines/composition/index.ts';
import { inventory as base } from '../../engines/composition/fixtures/field-notes.ts';
import type { Page } from 'playwright';
const execute = promisify(execFile);

const designSource = { id: 'fixture', revision: '1', locator: 'sample' };

test('design measurements use the requested viewport, interaction state and motion preference', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lattice-design-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'iframe.html'), `<!doctype html>
<style>
  #target, #static { width: 100px; color: rgb(0, 0, 0); }
  @media (width: 480px) { #target { width: 120px; } }
  #target:hover { color: rgb(0, 100, 0); }
  #target:focus { color: rgb(0, 0, 100); }
  @media (prefers-reduced-motion: reduce) { #target { width: 140px; } }
</style>
<button id="target">Test button</button><div id="static">Static target</div>
<script>
  window.__STORYBOOK_ADDONS_CHANNEL__ = {
    on(event, listener) {
      if (event === 'storyFinished') queueMicrotask(() => listener({
        storyId: 'fixture--state', status: 'success'
      }));
    }
  };
</script>`);
  const check = { story: 'fixture--state', viewport: { width: 480, height: 320 }, source: designSource, selector: '#target' };
  const results = await checkBuiltStorybookDesign(dir, [
    { ...check, state: 'hover', css: { color: 'rgb(0, 100, 0)', width: '120px' } },
    { ...check, state: 'focus', css: { color: 'rgb(0, 0, 100)' } },
    { ...check, reducedMotion: true, css: { width: '140px' } },
    { ...check, css: { width: '121px' } },
    { ...check, selector: '#static', state: 'focus', css: { color: 'rgb(0, 0, 0)' } },
  ]);
  assert.deepEqual(results.map(({ status }) => status), ['passed', 'passed', 'passed', 'failed', 'failed']);
  assert.deepEqual(results[3].observed, { width: '120px' });
  assert.deepEqual(results[4].observed, { color: 'rgb(0, 0, 0)' });
  assert.match(results[4].error ?? '', /did not enter focus state/);
});

test('the built catalog renders reviewed exports and rejects broken binding and design stories', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lattice-catalog-browser-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await symlink(resolve(import.meta.dirname, 'node_modules'), join(dir, 'node_modules'), 'dir');
  await mkdir(join(dir, '.storybook'));
  await writeFile(join(dir, 'package.json'), '{"name":"lattice-catalog-fixture","private":true,"type":"module"}');
  await writeFile(join(dir, '.storybook/preview.ts'), `
export default { parameters: { options: { fixtureMode: 'starter-option' } } };`);
  await writeFile(join(dir, '.storybook/main.ts'), `
export default {
  framework: '@storybook/react-vite',
  docs: { defaultName: 'Reference' },
  previewHead: (head) => head + '<style>body { --fixture-shell:ready; }</style>',
};`);
  await writeFile(join(dir, 'stories.tsx'), `
import React from 'react';
export default { tags: ['autodocs', 'fixture-meta'] };
export function HTMLBlock({ label }, { parameters }) {
  return <p data-fixture-mode={parameters.options.fixtureMode}>Function rendered {label}</p>;
}
HTMLBlock.args = { label: 'with fixture args' };
HTMLBlock.storyName = 'Committed display name';
HTMLBlock.tags = ['fixture-story'];
export const Broken = { render: () => { throw new Error('Fixture failed to render'); } };`);
  await writeFile(join(dir, 'bindings.ts'), `
export const cms = {
  Intro: { placement: 'intro', fields: {
    Title: {
      type: 'Text', basis: 'proposed', required: 'Optional',
      templateId: 'proposed-template', fieldId: 'proposed-field', renderingId: 'proposed-rendering',
      liveValidator: 'proposed-validator', nativeConfirmation: 'Confirmed',
    },
  } },
};`);
  const shellCheck: StorybookDesignCheck = {
    story: 'templates-welcome--html-block', source: designSource, viewport: { width: 800, height: 600 },
    selector: 'body', css: { '--fixture-shell': 'ready' },
  };
  const catalog = {
    title: 'Welcome page',
    bindings: { source: 'bindings.ts', models: 'cms' },
    examples: [
      { id: 'templates-welcome', title: 'Templates/Welcome page', source: 'stories.tsx', exportName: 'HTMLBlock' },
      { id: 'components-named', title: 'Components/Named', source: 'stories.tsx', exportName: 'HTMLBlock', name: 'Catalog display name' },
      { id: 'primitives-text', title: 'Primitives/Text', source: 'stories.tsx', exportName: 'HTMLBlock' },
      { id: 'styleguide-tokens', title: 'Styleguide/Tokens', source: 'stories.tsx', exportName: 'HTMLBlock' },
    ],
    modules: [{
      id: 'modules-intro', title: 'Introduction', source: 'stories.tsx', exportName: 'HTMLBlock', model: 'Intro',
      specification: 'intro.spec.json',
    }],
    designChecks: [shellCheck],
  };
  const citation = { artifactId: 'intro-brief', revision: 'v2', locator: 'paragraph 7' };
  await writeFile(join(dir, 'intro.spec.json'), JSON.stringify({
    name: 'Introduction', overview: 'An introductory message.', fields: [], checks: ['Read the introduction.'],
    mapping: { decision: 'new', component: 'Intro', renderingId: null, reason: 'Initial design.' },
    sections: [{ id: 'intro', heading: 'Introduction text', group: 'Component elements', behavior: 'Read the introduction.', evidence: [citation] }],
    requirements: [{ id: 'INTRO-1', sectionId: 'intro', category: 'Rendering and display', behavior: 'Display introduction', verification: ['browser'], evidence: [citation] }],
  }));
  const input = {
    catalog,
    specificationSources: [{ id: citation.artifactId, revision: citation.revision, locator: citation.locator, label: 'Approved introduction', url: 'https://example.org/brief' }, { id: 'brief', revision: '1', locator: 'line:1' }],
    reviewedPaths: new Set(['.storybook/main.ts', '.storybook/preview.ts', 'stories.tsx', 'bindings.ts', 'intro.spec.json']),
    spec: {
      name: 'Welcome page', overview: 'An assembled welcome page.', fields: [], checks: ['Check the placed introduction and the page layout.'],
      mapping: { decision: 'new' as const, component: 'Welcome page', renderingId: null, reason: 'Initial design.' },
      sections: [{ id: 'intro', heading: 'Introduction text', behavior: 'Read the introduction.', evidence: [{ artifactId: 'brief', revision: '1', locator: 'line:1' }] }],
      requirements: [{ id: 'AC-1', sectionId: 'intro', category: 'Rendering and display' as const, behavior: 'Display introduction', verification: ['browser'], evidence: [{ artifactId: 'brief', revision: '1', locator: 'line:1' }] }],
    },
    revision: 'r1', specId: 'lattice-specification-welcome',
  };
  async function build(config: string) {
    try {
      await execute(join(dir, 'node_modules/.bin/storybook'), ['build', '--disable-telemetry', '--config-dir', config], {
        cwd: dir, env: { ...process.env, STORYBOOK_DISABLE_TELEMETRY: '1' },
      });
    } catch (error) {
      const { stdout, stderr } = error as { stdout: string; stderr: string };
      throw new Error('Catalog Storybook build failed\n' + stdout + stderr, { cause: error });
    }
    const { entries } = JSON.parse(await readFile(join(dir, 'storybook-static/index.json'), 'utf8'));
    const example = entries['templates-welcome--html-block'];
    assert.equal(example.name, 'Committed display name');
    assert.ok(example.tags.includes('fixture-meta'));
    assert.ok(example.tags.includes('fixture-story'));
    assert.equal(entries['components-named--html-block'].name, 'Catalog display name');
    assert.equal(entries['templates-welcome--reference'].type, 'docs');
    assert.equal(entries['templates-welcome--reference'].importPath, example.importPath);
  }
  const { storybookDir, designChecks } = await buildStorybookCatalog(dir, input, build);
  assert.deepEqual(designChecks?.map(({ status }) => status), ['passed']);

  const server = createHttpServer(async (req, res) => {
    try {
      const path = new URL(req.url!, 'http://127.0.0.1').pathname.slice(1);
      if (!await streamStorybookFile(storybookDir, path, res)) res.writeHead(404).end();
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(7_000);
      for (const story of [shellCheck.story, 'modules-intro--preview']) {
        await page.goto(origin + '/iframe.html?viewMode=story&id=' + story);
        const fixture = page.getByText('Function rendered with fixture args', { exact: true });
        await fixture.waitFor();
        assert.equal(await fixture.getAttribute('data-fixture-mode'), 'starter-option');
      }
      await page.goto(origin + '/?path=/story/templates-welcome--html-block');
      const groups = page.locator('.sidebar-subheading:visible');
      const expectedGroups = ['Styleguide', 'Primitives', 'Components', 'Modules', 'Templates'];
      await groups.nth(expectedGroups.length - 1).waitFor();
      assert.deepEqual((await groups.allTextContents()).map((label) => label.trim()), expectedGroups);
      await page.goto(origin + '/iframe.html?viewMode=story&id=lattice-specification-welcome--specification');
      await page.getByRole('heading', { name: 'Module Content Types & CMS Bindings' }).waitFor();
      assert.match(await page.getByRole('link', { name: 'Introduction', exact: true }).getAttribute('href') ?? '', /modules-intro--content-types$/);
      await page.goto(origin + '/iframe.html?viewMode=story&id=lattice-specification-welcome--acceptance-criteria');
      await page.getByText('AC-1', { exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Content Types & CMS Bindings', exact: true }).count(), 0);
      await page.goto(origin + '/iframe.html?viewMode=story&id=modules-intro--specification');
      await page.getByRole('heading', { name: '1. Introduction text', exact: true }).waitFor();
      assert.ok(await page.getByRole('heading', { name: 'Overview', exact: true }).isVisible());
      assert.ok(await page.getByText('paragraph 7', { exact: false }).isVisible());
      assert.equal(await page.getByRole('link', { name: 'Approved introduction' }).getAttribute('href'), 'https://example.org/brief');
      assert.equal(await page.getByRole('columnheader').count(), 0);
      await page.getByRole('link', { name: 'Acceptance Criteria', exact: true }).click();
      const criteriaFrame = page.frameLocator('#storybook-preview-iframe');
      await criteriaFrame.getByRole('heading', { name: 'Rendering & Display' }).waitFor();
      const criterion = criteriaFrame.locator('#criterion-INTRO-1');
      assert.match(await criterion.innerText(), /\[e2e\].*INTRO-1.*Display introduction/);
      assert.equal(await criterion.getByRole('link', { name: 'Source 1' }).getAttribute('href'), '#source-1');
      await page.goto(origin + '/iframe.html?viewMode=story&id=modules-intro--content-types');
      await page.getByRole('columnheader', { name: 'Live validator', exact: true }).waitFor();
      const headers = await page.getByRole('columnheader').allTextContents();
      const validatorColumn = headers.indexOf('Live validator');
      assert.ok(validatorColumn >= 0);
      const row = page.getByRole('row', { name: /Title/ });
      assert.equal(await row.locator('th,td').nth(validatorColumn).innerText(), 'Pending');
      await row.getByText('Proposed field', { exact: true }).waitFor();
      assert.ok(await row.getByText('Proposed', { exact: true }).isVisible());
      assert.ok(await page.getByText('Pending confirmation', { exact: true }).isVisible());
      assert.doesNotMatch(await page.locator('main').innerText(), /Confirmed|proposed-(template|field|rendering|validator)/);
    } finally {
      await browser.close();
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }

  const { designChecks: _checks, ...withoutChecks } = catalog;
  await assert.rejects(buildStorybookCatalog(dir, {
    ...input, catalog: { ...withoutChecks, modules: [{ ...catalog.modules[0], model: 'Missing' }] },
  }, build), /binding story failed: modules-intro--content-types/);
  const brokenStory = { id: 'components-broken', title: 'Components/Broken', source: 'stories.tsx', exportName: 'Broken' };
  await assert.rejects(buildStorybookCatalog(dir, {
    ...input, catalog: { ...withoutChecks, examples: [...catalog.examples, brokenStory] },
  }, build), /Storybook story failed: components-broken--broken/);
  const [broken] = await checkBuiltStorybookDesign(storybookDir, [{ ...shellCheck, story: 'components-broken--broken' }]);
  assert.equal(broken.status, 'failed');
  assert.match(broken.error ?? '', /Storybook reported/);
});

test(
  'AC-FIELDNOTE-2 and AC-LAYOUT-1: reviewed specification, production module and immutable layout draft',
  { timeout: 210_000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'lattice-render-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const starter = await generateSyntheticStarter(join(dir, 'starter'), { carousel: true });
    await symlink(resolve(import.meta.dirname, 'node_modules'), join(starter, 'node_modules'), 'dir');
    const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', STORYBOOK_DISABLE_TELEMETRY: '1' };
    // Use the frozen workspace's package binaries. The generated private project supports independent install.
    async function bin(name: string, args: string[]) {
      try {
        await execute(join(starter, 'node_modules', '.bin', name), args, {
          cwd: starter,
          env,
          maxBuffer: 12 * 1024 * 1024,
        });
      } catch (error) {
        throw Error(
          name +
            ' failed: ' +
            String(error) +
            '\n' +
            (error as { stdout: string }).stdout +
            (error as { stderr: string }).stderr,
        );
      }
    }
    await bin('vitest', ['run', 'components']);
    await bin('next', ['build', '--webpack']);
    await buildStorybookWithSpecification(starter, {
      moduleId: 'field-notes',
      revision: 'reviewed-spec-revision',
      storyPath: 'stories/Module.stories.tsx',
      spec: {
        name: 'Field notes',
        fields: [
          { name: 'Heading', templateId: 'private-template', fieldId: 'heading' },
          {
            name: 'Introduction',
            templateId: null,
            fieldId: null,
            authoring: {
              type: 'Single-line text',
              source: 'functional-specification',
              required: true,
              recommendedMaxCharacters: 72,
            },
          },
          {
            name: 'Summary',
            templateId: null,
            fieldId: null,
            authoring: { type: 'Rich text', source: 'starter-contract', required: false },
          },
          {
            name: 'Link',
            templateId: null,
            fieldId: null,
            authoring: { type: 'Link', source: 'proposed' },
          },
        ],
        checks: ['Check the note opens with a keyboard.'],
        mapping: { decision: 'reuse', component: 'Field note', renderingId: 'private-rendering', reason: 'Use the existing disclosure.' },
        requirements: [{
          id: 'AC-FIELDNOTE-2',
          behavior: 'Opening the note reveals its body.',
          verification: ['vitest', 'browser'],
          evidence: [{ artifactId: 'private-source', revision: 'source-revision', locator: 'private-locator' }],
        }],
      },
    }, () => {
      const evidence = [{ artifactId: 'brief', revision: 'v1', locator: 'paragraph 1' }];
      return buildStorybookWithSpecification(starter, {
        moduleId: 'summary', revision: 'r2', storyPath: 'stories/Module.stories.tsx',
        spec: { name: 'Summary', overview: 'A summary card.', checks: ['Show the summary.'],
          sections: [{ id: 'summary', heading: 'Summary', behavior: 'Show the summary.', evidence }],
          fields: [{ name: 'Summary title', fieldId: null, templateId: null, authoring: { source: 'functional-specification', required: true, type: 'Text' } }],
          requirements: [{ id: 'SUMMARY-1', category: 'Rendering and display', sectionId: 'summary', behavior: 'The summary is visible.', verification: ['browser'], evidence }],
        },
      }, () => bin('storybook', ['build', '--disable-telemetry']));
    });
    await assert.rejects(stat(join(starter, 'stories/lattice-specification-field-notes.stories.tsx')), { code: 'ENOENT' });
    await execute(
      process.execPath,
      ['--test', 'tests/field-note.browser.mjs', 'tests/carousel.browser.mjs'],
      { cwd: starter, env },
    );
    const acceptanceFile = 'tests/preview.browser.mjs';
    await writeFile(join(starter, acceptanceFile), `
import assert from 'node:assert/strict';
import { test } from 'node:test';
test('check both built previews', async () => {
  const app = await fetch(process.env.LATTICE_APP_URL);
  assert.match(await app.text(), /Coastal path/);
  const book = await fetch(new URL('/index.json', process.env.LATTICE_STORYBOOK_URL));
  assert.ok(Object.keys((await book.json()).entries).length);
});`);
    assert.deepEqual(
      await runBrowserAcceptance(starter, join(starter, 'storybook-static'), [acceptanceFile]),
      { files: [acceptanceFile], passed: 1, titles: ['check both built previews'] },
    );
    await writeFile(join(starter, acceptanceFile), 'export {};');
    await assert.rejects(runBrowserAcceptance(starter, join(starter, 'storybook-static'), [acceptanceFile]),
      /Every enrolled browser file must execute passing tests/);
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const nextPort = (probe.address() as AddressInfo).port;
    await new Promise<void>((ok) => probe.close(() => ok()));
    const app = spawn(
      join(starter, 'node_modules', '.bin/next'),
      ['start', '--hostname', '127.0.0.1', '--port', String(nextPort)],
      { cwd: starter, env, stdio: 'ignore' },
    );
    t.after(async () => {
      if (app.exitCode === null && app.signalCode === null) {
        const done = once(app, 'exit');
        app.kill();
        await done;
      }
    });
    let html = '';
    for (let i = 0; i < 100 && !html; i++) {
      try {
        const res = await fetch('http://127.0.0.1:' + nextPort);
        if (res.ok) html = await res.text();
      } catch {
        /* Wait for Next startup. */
      }
      if (!html) await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.match(html, /<h2[^>]*>Coastal path<\/h2>/);
    assert.doesNotMatch(html, /reviewed-spec-revision|AC-FIELDNOTE-2/);
    const gallery = await fetch('http://127.0.0.1:' + nextPort + '/gallery');
    assert.equal(gallery.status, 200);
    assert.match(await gallery.text(), /Notes from the trail/);
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '';
    assert.deepEqual(JSON.parse(json), {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      inLanguage: 'en',
      name: 'Field notes',
    });
    const storybookDir = join(starter, 'storybook-static');
    const index = JSON.parse(await readFile(join(storybookDir, 'index.json'), 'utf8'));
    assert.equal(index.entries['modules-field-notes--pair'].title, 'Modules/Field notes');
    assert.equal(index.entries['lattice-specification-field-notes--specification'].title, 'Modules/Field notes/Specification');
    const entries = Object.values(index.entries) as { title: string }[];
    for (const group of ['Styleguide', 'Primitives', 'Components', 'Modules', 'Templates'])
      assert.ok(entries.some((e) => e.title.startsWith(group + '/')));
    const inventory = structuredClone(base);
    const header = inventory.slots.find((s) => s.id === 'header')!;
    const left = inventory.slots.find((s) => s.id === 'left')!;
    const related = {
      ...left,
      id: 'related',
      label: 'Related',
      axis: 'stack' as const,
      order: [] as string[],
    };
    inventory.slots.push(related);
    const coast = inventory.placements.find((p) => p.uid === 'coast')!;
    for (const [uid, binding, remove] of [
      ['orphan', 'unbound', 'verified'],
      ['shared', 'shared', 'verified'],
      ['uncertain', 'verified', 'unknown'],
    ] as const) {
      inventory.placements.push({ ...coast, uid, binding, remove, fields: { heading: { value: uid } } });
      related.order.push(uid);
    }
    inventory.slots.push({
      ...left,
      id: 'incompatible',
      label: 'Incompatible',
      order: [],
      allowedDefinitions: [],
    });
    inventory.slots.push({
      ...left,
      id: 'below-header',
      label: 'Below header',
      order: ['protected-child'],
      parentUid: header.order[0],
    });
    inventory.placements.push({
      ...coast,
      uid: 'protected-child',
      fields: { heading: { value: 'Nested header' } },
    });
    const build = {
      runId: 'browser-run-' + randomUUID(),
      target: inventory.target,
      buildId: 'tested-build',
      commit: 'verified-fixture',
      storybookDir,
    };
    const review = createLayoutReviewServer({ directory: dir, build, inventory });
    await review.ready;
    review.server.listen(0, '127.0.0.1');
    await once(review.server, 'listening');
    t.after(
      () =>
        new Promise<void>((ok) => {
          review.server.closeAllConnections();
          review.server.close(() => ok());
        }),
    );
    const origin = 'http://127.0.0.1:' + (review.server.address() as AddressInfo).port;
    const browser = await chromium.launch();
    t.after(() => browser.close());
    async function open() {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
      const page = await context.newPage();
      page.setDefaultTimeout(7_000);
      await page.goto(origin + '/session/' + review.issueSession());
      await page.goto(
        origin + '/builds/tested-build/iframe.html?id=templates-two-column--arrange-layout&viewMode=story',
      );
      await page.getByRole('button', { name: 'Arrange layout' }).click();
      await page.getByRole('button', { name: 'Save draft' }).waitFor();
      return page;
    }
    async function choose(page: Page, name: string, dest: string) {
      await page.getByRole('button', { name: 'Move ' + name, exact: true }).click();
      await page.getByLabel('Destination').selectOption({ label: dest });
      await page.getByRole('button', { name: 'Move here' }).click();
    }
    const page = await open();
    const specificationStory = origin + '/builds/tested-build/iframe.html?id=lattice-specification-field-notes--specification&viewMode=story';
    assert.equal((await fetch(specificationStory)).status, 403);
    const docs = await page.context().newPage();
    await docs.goto(specificationStory.replace('field-notes--specification', 'summary--content-types'));
    await docs.getByRole('rowheader', { name: 'Summary title' }).waitFor();
    await docs.goto(specificationStory.replace('field-notes--specification', 'summary--acceptance-criteria'));
    await docs.getByText('SUMMARY-1', { exact: true }).waitFor();
    assert.equal(await docs.getByRole('table').count(), 0);
    await docs.goto(specificationStory);
    await docs.getByRole('heading', { name: 'Field notes specification' }).waitFor();
    assert.ok(await docs.getByRole('heading', { name: 'Functional specification' }).isVisible());
    assert.ok(await docs.getByRole('heading', { name: 'Acceptance criteria' }).isVisible());
    const functionalSpec = docs.getByRole('region', { name: 'Functional specification' });
    assert.ok(await functionalSpec.getByText('reuse', { exact: true }).isVisible());
    assert.match(await functionalSpec.innerText(), /Use the existing disclosure\./);
    await docs.getByText('Spec revision', { exact: true }).click();
    assert.ok(await docs.getByText('reviewed-spec-revision', { exact: true }).isVisible());
    const field = (name: string) => docs.locator('dl > div').filter({ has: docs.getByText(name, { exact: true }) });
    assert.ok(await field('Heading').getByText('Type pending', { exact: true }).isVisible());
    assert.ok(await field('Heading').getByText('Requirement pending', { exact: true }).isVisible());
    assert.ok(await field('Introduction').getByText('Single-line text', { exact: true }).isVisible());
    assert.ok(await field('Introduction').getByText('Required', { exact: true }).isVisible());
    assert.match(await field('Introduction').innerText(), /Functional specification/);
    assert.ok(await field('Introduction').getByText('Recommended maximum of 72 characters', { exact: true }).isVisible());
    assert.ok(await field('Summary').getByText('Optional', { exact: true }).isVisible());
    assert.match(await field('Summary').innerText(), /Starter contract/);
    assert.ok(await field('Link').getByText('Requirement pending', { exact: true }).isVisible());
    assert.match(await field('Link').innerText(), /Proposed/);
    assert.ok(await docs.getByText('AC-FIELDNOTE-2', { exact: true }).isVisible());
    assert.ok(await docs.getByText('Verify with Vitest, Browser', { exact: true }).isVisible());
    assert.doesNotMatch(await docs.locator('main').innerText(), /private-source|private-locator|private-rendering|private-template/);
    await docs.close();
    // The story uses the same production details/summary and SDK field renderer as Next.
    await page.locator('[data-uid="coast"] summary').click();
    assert.ok(await page.getByText('The trail opens at low tide.').isVisible());
    assert.ok(await page.getByRole('heading', { name: 'Nested header' }).isVisible());
    for (const name of ['header', 'footer', 'orphan', 'shared', 'uncertain', 'Nested header']) {
      assert.equal(await page.getByRole('button', { name: 'Move ' + name, exact: true }).count(), 0);
    }
    const body = initialDraft(inventory);
    const api = origin + '/runs/' + build.runId + '/layout-drafts';
    async function post(url: string, doc: unknown) {
      return page.request.post(url, { data: doc, headers: { Origin: origin } });
    }
    for (const [uid, fromSlotId, toSlotId] of [
      ['footer', 'footer', 'right'],
      ['orphan', 'related', 'right'],
      ['shared', 'related', 'right'],
      ['uncertain', 'related', 'right'],
      ['protected-child', 'below-header', 'right'],
      ['coast', 'left', 'below-header'],
      ['coast', 'left', 'incompatible'],
    ]) {
      const bad = { ...body, moves: [{ uid, fromSlotId, toSlotId, position: 0 }] };
      assert.equal((await post(api, { previousRevision: 0, draft: bad })).status(), 409);
    }
    assert.equal(
      (await post(api, { previousRevision: 0, draft: { ...body, target: 'wrong' } })).status(),
      409,
    );
    assert.equal(
      (await post(api.replace(build.runId, 'another-run'), { previousRevision: 0, draft: body })).status(),
      404,
    );
    await page
      .getByRole('button', { name: 'Move Coastal path', exact: true })
      .dragTo(page.locator('[data-gap="left-2"]'));
    await page.waitForFunction(
      () => document.querySelector('[data-slot="left"] > [data-uid]')?.getAttribute('data-uid') === 'ridge',
    );
    assert.deepEqual(
      await page
        .locator('[data-slot="left"] > [data-uid]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-uid'))),
      ['ridge', 'coast'],
    );
    await page.reload();
    await page.getByRole('button', { name: 'Arrange layout' }).click();
    // Actual pointer drag from the row into a previously empty column.
    const handle = page.getByRole('button', { name: 'Move Coastal path', exact: true });
    const gap = page.locator('[data-gap="right-0"]');
    await handle.dragTo(gap);
    await page.locator('[data-slot="right"] [data-uid="coast"]').waitFor();
    assert.match((await page.getByRole('status').first().textContent()) ?? '', /Coastal path|Unsaved/);
    await page.route('**/layout-drafts', (route) => route.abort());
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page
      .locator('output')
      .filter({ hasText: /Unsaved ·/ })
      .waitFor();
    assert.ok(await page.locator('[data-slot="right"] [data-uid="coast"]').isVisible());
    await page.unroute('**/layout-drafts');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByText('Saved · revision 1', { exact: true }).waitFor();
    await choose(page, 'Ridge walk', 'Right · position 1');
    // Keyboard-only reordering within a vertical stack.
    await handle.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('combobox', { name: 'Destination' });
    assert.ok(await menu.evaluate((el) => document.activeElement === el));
    await menu.press('r');
    assert.equal(await menu.locator('option:checked').innerText(), 'Right · position 1');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.ok(await handle.evaluate((el) => document.activeElement === el));
    assert.deepEqual(
      await page
        .locator('[data-slot="right"] > [data-uid]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-uid'))),
      ['coast', 'ridge'],
    );
    // An open move form cannot change the layout while its save response is pending.
    const rightOrder = () =>
      page
        .locator('[data-slot="right"] > [data-uid]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-uid')));
    await page.getByRole('button', { name: 'Move Ridge walk', exact: true }).click();
    let release: () => void = () => {};
    const held = new Promise<void>((ok) => {
      release = () => ok();
    });
    await page.route('**/layout-drafts', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByRole('button', { name: 'Move here', disabled: true }).waitFor();
    await page.locator('.layout-move').evaluate((form) => (form as HTMLFormElement).requestSubmit());
    assert.deepEqual(await rightOrder(), ['coast', 'ridge']);
    release();
    await page.getByText('Saved · revision 2', { exact: true }).waitFor();
    await page.unroute('**/layout-drafts');
    const stored = await (await page.request.get(api + '/layout-' + build.buildId + '/2')).json();
    assert.deepEqual(await rightOrder(), validateLayout(inventory, stored.draft).get('right'));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.setViewportSize({ width: 380, height: 800 });
    const columns = await page
      .locator('[data-columns] > section')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    assert.ok(columns[1].y >= columns[0].bottom);
    const fresh = await open();
    await fresh.getByText('Saved · revision 2', { exact: true }).waitFor();
    await fresh.getByLabel('Revision', { exact: true }).selectOption('1');
    // Choosing a revision without opening it cannot select the open revision 2 for delivery.
    await fresh.getByRole('button', { name: 'Select for delivery', disabled: true }).waitFor();
    assert.ok(await fresh.getByRole('button', { name: 'Select for delivery' }).isDisabled());
    await fresh.getByRole('button', { name: 'Open revision' }).click();
    await fresh.getByText('Saved · revision 1', { exact: true }).waitFor();
    await fresh.getByRole('button', { name: 'Select for delivery' }).click();
    await fresh.getByText(/Selected revision 1 for delivery/).waitFor();
    const selected = await review.loadSelected();
    assert.equal(selected.receipt.revision, 1);
    assert.deepEqual(selected.draft.moves, [
      { uid: 'coast', fromSlotId: 'left', toSlotId: 'right', position: 0 },
    ]);
  },
);
