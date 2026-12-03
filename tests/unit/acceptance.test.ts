import { afterEach, expect, test, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { zipSync, strToU8 } from 'fflate';
import ExcelJS from 'exceljs';
import { extractDocument } from '../../packages/adapters/sources/documents.ts';
import { importArtifact } from '../../packages/engines/intake/index.ts';
import { validateSpecification } from '../../packages/engines/specification/index.ts';
import { matchVitest } from '../../packages/engines/verification/test-evidence.ts';
import { authorities } from '../../packages/engines/specification/authority.ts';
import { mapComponent } from '../../packages/engines/specification/patterns.ts';
import { initialDraft, validateLayout } from '../../packages/engines/composition/index.ts';
import { inventory as layoutFixture } from '../../packages/engines/composition/fixtures/field-notes.ts';
let directory: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});
test('AC-INTAKE-1 preserves Word paragraph numbers and Excel cell coordinates', async () => {
  const file = Buffer.from(
    zipSync({
      'word/document.xml': strToU8(
        '<w:document><w:body><w:p/><w:p><w:r><w:t>Find a team</w:t></w:r></w:p></w:body></w:document>',
      ),
    }),
  );
  expect((await extractDocument(file, '.docx')).evidence).toEqual([
    { locator: 'paragraph:2', text: 'Find a team' },
  ]);
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Directory').getCell('C4').value = 'Practice';
  expect((await extractDocument(Buffer.from(await wb.xlsx.writeBuffer()), '.xlsx')).evidence).toEqual([
    { locator: 'Directory!C4', text: 'Practice' },
  ]);
});
test('AC-SPEC-1 rejects stale evidence and a field from another template', async () => {
  directory = await mkdtemp(join(tmpdir(), 'lattice-spec-'));
  vi.stubEnv('LATTICE_HOME', directory);
  vi.stubEnv('DBOS_SYSTEM_DATABASE_URL', '');
  const source = await importArtifact('run', 'Show title', { text: true, id: 'brief' });
  const value = {
    name: 'News',
    requirements: [
      {
        id: 'AC-1',
        behavior: 'Show the title',
        evidence: [{ artifactId: 'brief', revision: source.revision, locator: 'line:1' }],
      },
    ],
    checks: ['Visible title'],
    fields: [{ name: 'Title', templateId: 'news', fieldId: 'heading' }],
    mapping: {
      decision: 'reuse',
      component: 'News',
      renderingId: 'news-view',
      reason: 'Existing news content and rendering',
    },
  };
  const inventory = {
    templates: [
      { id: 'news', fieldIds: ['heading'] },
      { id: 'team', fieldIds: ['avatar'] },
    ],
    renderings: [{ id: 'news-view', component: 'News', templateIds: ['news'], slots: ['main'] }],
  };
  expect(await validateSpecification('run', value, inventory)).toEqual(value);
  const withAuthoring = {
    ...value,
    fields: [
      ...value.fields,
      {
        name: 'Introduction',
        templateId: null,
        fieldId: null,
        authoring: {
          source: 'functional-specification',
          type: 'Single-line text',
          required: false,
          recommendedMaxCharacters: 72,
        },
      },
      { name: 'Body', templateId: null, fieldId: null, authoring: { source: 'proposed', type: 'Rich text' } },
    ],
  };
  expect(await validateSpecification('run', withAuthoring, inventory)).toEqual(withAuthoring);
  for (const authoring of [
    { type: 'Single-line text', required: true },
    { source: 'proposed', required: 'false' },
    { source: 'proposed', recommendedMaxCharacters: 0 },
    { source: 'proposed', recommendedMaxCharacters: 7.5 },
  ]) {
    const fields = [{ ...value.fields[0], authoring }];
    await expect(validateSpecification('run', { ...value, fields }, inventory)).rejects.toThrow('Invalid module spec');
  }
  value.fields[0].fieldId = 'avatar';
  await expect(validateSpecification('run', value, inventory)).rejects.toThrow(
    'outside the verified template',
  );
  await importArtifact('run', 'Replacement', { text: true, id: 'brief' });
  await expect(validateSpecification('run', value, inventory)).rejects.toThrow('Stale or missing');
});
test('AC-MAPPING-1 retains ambiguous component aliases and uses a target-specific field profile', async () => {
  expect(authorities('contentstack').cmsProfile).toBe('contentstack.cma.saas');
  expect(authorities('optimizely-saas').cmsProfile).toBe('optimizely-saas.cms-api-v1');
  const mapping = await mapComponent('example', 'Banner');
  expect(mapping.patterns.length).toBeGreaterThan(1);
  expect(mapping.candidates).toEqual([]);
});
test('AC-TESTS-1 only counts executed passing tests for the exact criterion', () => {
  const report = {
    success: true,
    numFailedTests: 0,
    testResults: [
      {
        assertionResults: [
          { title: 'AC-10 checks labels', status: 'passed' },
          { title: 'AC-1 checks order', status: 'skipped' },
        ],
      },
    ],
  };
  expect(matchVitest(['AC-10'], report)[0].criterionId).toBe('AC-10');
  expect(() => matchVitest(['AC-1'], report)).toThrow('Missing executed Vitest result for AC-1');
});

test('AC-MOTION-1 retains Make source lines for designer timing without executing the export', async () => {
  const bytes = Buffer.from(
    zipSync({
      'src/Card.tsx': strToU8(
        'export const animation = { opacity: 1 };\nconst transition = { duration: 0.25 };',
      ),
      'node_modules/fixture/unrelated.ts': strToU8('const duration = 100;'),
    }),
  );
  const result = await extractDocument(bytes, '.zip');
  expect(result.status).toBe('extracted');
  expect(result.evidence).toContainEqual({
    locator: 'src/Card.tsx#L2',
    text: 'const transition = { duration: 0.25 };',
  });
  expect(result.evidence.some((row) => row.locator.startsWith('node_modules/'))).toBe(false);
  expect((await extractDocument(Buffer.from('native container'), '.make')).status).toBe('reference-only');
  const metadataOnly = Buffer.from(zipSync({ 'meta.json': strToU8('{"label":"prototype"}') }));
  expect((await extractDocument(metadataOnly, '.make')).status).toBe('reference-only');
});

test('AC-MOTION-2 binds the designer viewport and supplemental preview to an imported revision', async () => {
  directory = await mkdtemp(join(tmpdir(), 'lattice-motion-'));
  vi.stubEnv('LATTICE_HOME', directory);
  vi.stubEnv('DBOS_SYSTEM_DATABASE_URL', '');
  const file = join(directory, 'sample.zip');
  await writeFile(file, zipSync({ 'App.tsx': strToU8('const duration = 0.15;') }));
  const options = { id: 'menu-motion', viewport: 'mobile', preview: 'https://example.org/preview' };
  const first = await importArtifact('run', file, options);
  expect(first.evidence).toContainEqual({ locator: 'sample:preview', text: options.preview });
  expect((await importArtifact('run', file, options)).revision).toEqual(first.revision);
  const other = await importArtifact('run', file, { ...options, viewport: 'desktop' });
  expect(other.sample?.contentDigest).toEqual(first.sample?.contentDigest);
  expect(other.revision).not.toEqual(first.revision);
});

async function isolatedRun() {
  directory = await mkdtemp(join(tmpdir(), 'lattice-intake-'));
  vi.stubEnv('LATTICE_HOME', directory);
  vi.stubEnv('DBOS_SYSTEM_DATABASE_URL', '');
  return directory;
}
const makeLink = 'https://www.figma.com/make/Abc123/Card';
// A local stand-in for the Figma MCP exchange; nothing leaves the process.
function mockMakeServer(advertised: string[], texts: Record<string, string>) {
  const prefix = 'file://figma/make/source/Abc123/';
  vi.stubEnv('FIGMA_MCP_ACCESS_TOKEN', 'test-token');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { id, method, params } = JSON.parse(String(init?.body));
      if (method === 'notifications/initialized') return new Response(null, { status: 202 });
      const name = method === 'resources/read' ? String(params.uri).slice(prefix.length) : '';
      const result =
        method === 'tools/call'
          ? { content: [{ type: 'text', text: advertised.map((file) => prefix + file).join('\n') }] }
          : method === 'resources/read'
            ? { contents: Object.hasOwn(texts, name) ? [{ uri: params.uri, text: texts[name] }] : [] }
            : {};
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
        headers: { 'content-type': 'application/json', 'Mcp-Session-Id': 'session' },
      });
    }),
  );
}

test('AC-MOTION-3 cites Motion for React presence and scroll-triggered lines by their own locators', async () => {
  const card = [
    '<AnimatePresence>',
    'const first = 1;',
    'const second = 2;',
    'const third = 3;',
    'const fourth = 4;',
    '<motion.li exit={{ opacity: 0 }} whileInView={{ opacity: 1 }} />',
  ].join('\n');
  const result = await extractDocument(Buffer.from(zipSync({ 'src/Card.tsx': strToU8(card) })), '.zip');
  expect(result.evidence).toContainEqual({ locator: 'src/Card.tsx#L1', text: '<AnimatePresence>' });
  expect(result.evidence).toContainEqual({
    locator: 'src/Card.tsx#L6',
    text: '<motion.li exit={{ opacity: 0 }} whileInView={{ opacity: 1 }} />',
  });
});

test('AC-MOTION-4 gives an exported folder the same revision under English and Danish collation', async () => {
  const root = await isolatedRun();
  const folder = join(root, 'export');
  await mkdir(folder);
  await writeFile(join(folder, 'z.tsx'), 'const duration = 1;');
  await writeFile(join(folder, 'æ.tsx'), 'const duration = 2;');
  const orders: number[] = [];
  const revisions: string[] = [];
  for (const locale of ['en', 'da']) {
    const collator = new Intl.Collator(locale);
    const spy = vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (
      this: string,
      that: string,
    ) {
      return collator.compare(String(this), that);
    } as typeof String.prototype.localeCompare);
    try {
      orders.push(Math.sign('æ.tsx'.localeCompare('z.tsx')));
      revisions.push((await importArtifact('run', folder, { id: 'folder-' + locale })).revision);
    } finally {
      spy.mockRestore();
    }
  }
  expect(orders).toEqual([-1, 1]);
  expect(revisions[1]).toEqual(revisions[0]);
});

test('AC-INTAKE-2 reports a damaged code ZIP as a read failure and an opaque Make file as reference-only', async () => {
  const root = await isolatedRun();
  const bytes = Buffer.from('not a zip archive');
  await writeFile(join(root, 'sample.zip'), bytes);
  await writeFile(join(root, 'sample.make'), bytes);
  const zip = await importArtifact('run', join(root, 'sample.zip'), { id: 'damaged-zip' });
  expect(zip.status).toBe('partial');
  expect(zip.evidence).toEqual([]);
  expect(zip.warnings).toContain('The code archive is not a readable ZIP file.');
  expect(await readFile(zip.original!)).toEqual(bytes);
  const make = await importArtifact('run', join(root, 'sample.make'), { id: 'native-make' });
  expect(make.status).toBe('reference-only');
});

test('AC-MOTION-5 reports an advertised Make component without returned source as a read failure', async () => {
  await isolatedRun();
  const motionLine = 'const transition = { duration: 0.2 };';
  mockMakeServer(['src/Missing.tsx'], {});
  const failed = await importArtifact('run', makeLink, { id: 'make-missing' });
  expect(failed.status).toBe('unavailable');
  expect(failed.warnings.some((w) => w.includes('src/Missing.tsx'))).toBe(true);
  mockMakeServer(['src/Missing.tsx', 'src/Card.tsx'], { 'src/Card.tsx': motionLine });
  const partial = await importArtifact('run', makeLink, { id: 'make-partial' });
  expect(partial.status).toBe('partial');
  expect(partial.warnings.some((w) => w.includes('src/Missing.tsx'))).toBe(true);
  expect(partial.evidence).toContainEqual({ locator: 'src/Card.tsx#L1', text: motionLine });
});

test('AC-MOTION-6 gives a linked Make project the same revision whatever the resource order', async () => {
  await isolatedRun();
  const texts = {
    'src/Card.tsx': 'const transition = { duration: 0.2 };',
    'src/List.tsx': 'const spring = { stiffness: 300 };',
  };
  mockMakeServer(['src/Card.tsx', 'src/List.tsx'], texts);
  const first = await importArtifact('run', makeLink, { id: 'make-order', viewport: 'desktop' });
  mockMakeServer(['src/List.tsx', 'src/Card.tsx'], texts);
  const second = await importArtifact('run', makeLink, { id: 'make-order', viewport: 'desktop' });
  for (const artifact of [first, second]) {
    expect(artifact.evidence).toContainEqual({ locator: 'src/Card.tsx#L1', text: texts['src/Card.tsx'] });
    expect(artifact.evidence).toContainEqual({ locator: 'src/List.tsx#L1', text: texts['src/List.tsx'] });
  }
  expect(second.sample?.contentDigest).toEqual(first.sample?.contentDigest);
  expect(second.revision).toEqual(first.revision);
});

test('AC-MOTION-7 extracts a Make code archive served over HTTPS with an upper-case extension', async () => {
  await isolatedRun();
  const motionLine = 'const transition = { duration: 0.3 };';
  const archive = new Uint8Array(zipSync({ 'src/Card.tsx': strToU8(motionLine) }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(archive)),
  );
  const artifact = await importArtifact('run', 'https://example.org/exports/Card.ZIP', { id: 'remote-make' });
  expect(artifact.status).toBe('extracted');
  expect(artifact.evidence).toContainEqual({ locator: 'src/Card.tsx#L1', text: motionLine });
});

test('AC-SPEC-2 binds an artifact revision to the evidence its reader returned', async () => {
  const root = await isolatedRun();
  for (const name of ['notes.bin', 'notes.txt']) await writeFile(join(root, name), 'Show the title');
  const unsupported = await importArtifact('run', join(root, 'notes.bin'), { id: 'notes' });
  const supported = await importArtifact('run', join(root, 'notes.txt'), { id: 'notes' });
  expect(unsupported.status).toBe('reference-only');
  expect(supported.revision).not.toEqual(unsupported.revision);
  expect((await importArtifact('run', join(root, 'notes.txt'), { id: 'notes' })).revision).toEqual(
    supported.revision,
  );
  const value = {
    name: 'News',
    requirements: [
      {
        id: 'AC-1',
        behavior: 'Show the title',
        evidence: [{ artifactId: 'notes', revision: supported.revision, locator: 'line:1' }],
      },
    ],
    checks: ['Visible title'],
    fields: [{ name: 'Title', templateId: 'news', fieldId: 'heading' }],
    mapping: {
      decision: 'reuse',
      component: 'News',
      renderingId: 'news-view',
      reason: 'Existing news content and rendering',
    },
  };
  const inventory = {
    templates: [{ id: 'news', fieldIds: ['heading'] }],
    renderings: [{ id: 'news-view', component: 'News', templateIds: ['news'], slots: ['main'] }],
  };
  expect(await validateSpecification('run', value, inventory)).toEqual(value);
});

test('AC-LAYOUT-2 a verified sibling move cannot shift a shared placement', () => {
  const layout = structuredClone(layoutFixture);
  const coast = layout.placements.find((p) => p.uid === 'coast')!;
  layout.placements.push({ ...coast, uid: 'shared', binding: 'shared' });
  layout.slots.find((s) => s.id === 'left')!.order = ['coast', 'shared', 'ridge'];
  const base = initialDraft(layout);
  const move = (uid: string) => ({
    ...base,
    moves: [{ uid, fromSlotId: 'left', toSlotId: 'right', position: 0 }],
  });
  expect(() => validateLayout(layout, move('coast'))).toThrow('Fixed position in left');
  expect(validateLayout(layout, move('ridge')).get('left')).toEqual(['coast', 'shared']);
});
