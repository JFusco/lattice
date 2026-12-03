import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { importArtifact, listArtifacts } from '../../packages/engines/intake/index.ts';
import { originalBytes } from '../../packages/storage/artifacts.ts';
import { publishSpecification, readSpecification } from '../../packages/engines/specification/store.ts';
import { ingestVitest, acceptanceReport } from '../../packages/engines/verification/test-evidence.ts';
import { recordEvent, telemetry } from '../../packages/orchestration/telemetry.ts';
import { database } from '../../packages/storage/database.ts';
test(
  'PostgreSQL restores artifact bytes, versioned criteria and commit-specific results without the intake workspace',
  { skip: !process.env.LATTICE_TEST_DATABASE_URL },
  async (t) => {
    process.env.DBOS_SYSTEM_DATABASE_URL = process.env.LATTICE_TEST_DATABASE_URL!;
    const run = randomUUID();
    const home = await mkdtemp(join(tmpdir(), 'lattice-postgres-'));
    t.after(async () => {
      await rm(home, { recursive: true, force: true });
      await database(async (client) => {
        for (const table of [
          'check_evidence',
          'criteria',
          'specifications',
          'artifact_versions',
          'documents',
          'events',
        ])
          await client.query('DELETE FROM lattice.' + table + ' WHERE run_id=$1', [run]);
      });
    });
    process.env.LATTICE_HOME = home;
    const artifact = await importArtifact(run, 'Welcome', { text: true, id: 'brief' });
    const first = await publishSpecification(run, 'intro', {
      name: 'Introduction',
      fields: [],
      checks: ['Show the heading'],
      requirements: [
        {
          id: 'AC-1',
          behavior: 'Show introduction',
          evidence: [{ artifactId: 'brief', revision: artifact.revision, locator: 'line:1' }],
        },
      ],
      mapping: { component: 'Intro', decision: 'new', renderingId: null, reason: 'No existing definition' },
    });
    const head = 'a'.repeat(40);
    await ingestVitest(run, 'intro', first.revision, head, {
      success: true,
      numFailedTests: 0,
      testResults: [{ assertionResults: [{ title: 'AC-1 renders heading', status: 'passed' }] }],
    });
    const event = { id: 'test-1', moduleId: 'intro', phase: 'test', attempt: 1, status: 'passed' };
    await recordEvent(run, event);
    await recordEvent(run, event);
    await rm(home, { recursive: true, force: true });
    assert.equal((await originalBytes(run, 'brief', artifact.revision)).toString(), 'Welcome');
    assert.equal((await listArtifacts(run))[0].revision, artifact.revision);
    assert.equal((await readSpecification(run, 'intro')).revision, first.revision);
    assert.equal((await acceptanceReport(run, head))[0].status, 'passed');
    assert.equal((await acceptanceReport(run, 'b'.repeat(40)))[0].status, 'pending');
    assert.equal((await telemetry(run)).length, 1);
    const saved = (await readSpecification(run, 'intro')).body;
    saved.requirements[0].behavior = 'Show the revised introduction';
    const second = await publishSpecification(run, 'intro', saved);
    assert.notEqual(second.revision, first.revision);
    assert.equal(
      (await readSpecification(run, 'intro', first.revision)).body.requirements[0].behavior,
      'Show introduction',
    );
    assert.equal((await acceptanceReport(run, head))[0].status, 'pending');
  },
);
