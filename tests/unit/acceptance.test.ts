import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
let directory: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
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
