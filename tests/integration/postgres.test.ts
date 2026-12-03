import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { importArtifact, listArtifacts } from '../../packages/engines/intake/index.ts';
import { originalBytes } from '../../packages/storage/artifacts.ts';
import { publishSpecification, readSpecification } from '../../packages/engines/specification/store.ts';
import { ingestBrowserChecks, ingestVitest, acceptanceReport } from '../../packages/engines/verification/test-evidence.ts';
import { recordEvent, telemetry } from '../../packages/orchestration/telemetry.ts';
import { database } from '../../packages/storage/database.ts';
import {
  activateReviewedBuild,
  prepareReview,
  readLayout,
  saveLayout,
  selectLayout,
} from '../../packages/adapters/storybook/storage.ts';
import { inventory } from '../../packages/engines/composition/fixtures/field-notes.ts';
import { initialDraft, movePlacement } from '../../packages/engines/composition/index.ts';
import { reuseSpecification } from '../../apps/worker/specification-source.ts';
import { enrollTarget, syntheticTarget } from '../../packages/adapters/cms/targets.ts';
import { createRun } from '../../packages/orchestration/run.ts';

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
          verification: ['vitest', 'browser'],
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
    await assert.rejects(ingestBrowserChecks(run, 'intro', first.revision, head, ['unrelated browser case']),
      /Missing executed browser result for AC-1/);
    assert.deepEqual(await ingestBrowserChecks(run, 'intro', first.revision, head, ['AC-1 shows the heading']),
      [{ criterionId: 'AC-1', title: 'AC-1 shows the heading' }]);
    assert.deepEqual((await acceptanceReport(run, head)).map(({ lane, status }) => [lane, status]),
      [['browser', 'passed'], ['vitest', 'passed']]);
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

test(
  'a split build carries forward the exact specification only with its original assigned evidence',
  { skip: !process.env.LATTICE_TEST_DATABASE_URL },
  async (t) => {
    process.env.DBOS_SYSTEM_DATABASE_URL = process.env.LATTICE_TEST_DATABASE_URL!;
    const home = await mkdtemp(join(tmpdir(), 'lattice-reuse-spec-'));
    const previousHome = process.env.LATTICE_HOME;
    process.env.LATTICE_HOME = home;
    const originalId = randomUUID();
    const nextId = randomUUID();
    t.after(async () => {
      if (previousHome === undefined) delete process.env.LATTICE_HOME;
      else process.env.LATTICE_HOME = previousHome;
      await rm(home, { recursive: true, force: true });
      await database(async (client) => {
        for (const table of ['criteria', 'specifications', 'artifact_versions', 'documents'])
          await client.query('DELETE FROM lattice.' + table + ' WHERE run_id=ANY($1::text[])', [[originalId, nextId]]);
      });
    });
    const target = 'fixture';
    enrollTarget(syntheticTarget(target));
    const module = { id: 'intro', objective: 'Render and verify the introduction.' };
    const original = await createRun(originalId, 'agents', { target, modules: [module] });
    const text = 'Render the introduction';
    const artifact = await importArtifact(original.id, text, { text: true, id: 'brief' });
    const evidence = { id: artifact.id, revision: artifact.revision, locator: 'line:1' };
    const first = await publishSpecification(original.id, module.id, {
      name: 'Introduction', fields: [], checks: ['Show the heading'],
      requirements: [{ id: 'AC-1', behavior: text, evidence: [{ artifactId: evidence.id, revision: evidence.revision, locator: evidence.locator }] }],
      mapping: { component: 'Intro', decision: 'new', renderingId: null, reason: 'No existing definition' },
    });
    const nextModule = { ...module, specificationSource: { runId: original.id, moduleId: module.id, revision: first.revision } };
    const next = await createRun(nextId, 'agents', { target, modules: [nextModule] });
    await assert.rejects(reuseSpecification(next, nextModule, [evidence]), /Stale or missing requirement evidence/);
    await importArtifact(next.id, text, { text: true, id: 'brief' });
    await assert.rejects(reuseSpecification(next, nextModule, []), /outside the assigned inputs/);
    const reused = await reuseSpecification(next, nextModule, [evidence]);
    assert.equal(reused.record.revision, first.revision);
    assert.equal(reused.inspection.provider, 'synthetic');
    assert.deepEqual((await readSpecification(next.id, module.id)).body, (await readSpecification(original.id, module.id)).body);
    assert.equal((await acceptanceReport(next.id, 'a'.repeat(40)))[0].status, 'pending');
  },
);

test(
  'a fresh reader restores the selected PostgreSQL layout revision and rejects changed content and a superseded build',
  { skip: !process.env.LATTICE_TEST_DATABASE_URL },
  async (t) => {
    process.env.DBOS_SYSTEM_DATABASE_URL = process.env.LATTICE_TEST_DATABASE_URL!;
    const runId = randomUUID();
    const home = await mkdtemp(join(tmpdir(), 'lattice-layout-db-'));
    const writer = join(home, 'writer');
    const reader = join(home, 'reader');
    const build = {
      runId,
      target: inventory.target,
      buildId: 'build-1',
      commit: 'a'.repeat(40),
      storybookDir: writer,
    };
    t.after(async () => {
      await rm(home, { recursive: true, force: true });
      await database((client) => client.query('DELETE FROM lattice.documents WHERE run_id=$1', [runId]));
    });

    await prepareReview(writer, build, inventory);
    const original = movePlacement(inventory, initialDraft(inventory), 'coast', 'right', 0);
    const first = await saveLayout(writer, build, inventory, original, 0);
    const updated = movePlacement(inventory, original, 'ridge', 'right', 1);
    const second = await saveLayout(writer, build, inventory, updated, 1);
    assert.equal(first.receipt.revision, 1);
    assert.equal(second.receipt.revision, 2);
    assert.notEqual(second.receipt.digest, first.receipt.digest);
    await assert.rejects(saveLayout(writer, build, inventory, updated, 1), /newer draft exists/);
    const reopened = await readLayout(writer, build, inventory, first.receipt.id, 1);
    assert.deepEqual(reopened, first);
    assert.deepEqual(await selectLayout(writer, build, inventory, reopened.receipt.id, 1), first.receipt);
    await rm(writer, { recursive: true, force: true });

    // Each invocation starts a new runtime and pool with an independent filesystem location.
    async function readInFreshProcess() {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `const [moduleUrl, directory, build, inventory] = process.argv.slice(1);
         const { readSelectedLayout } = await import(moduleUrl);
         const saved = await readSelectedLayout(directory, JSON.parse(build), JSON.parse(inventory));
         console.log(JSON.stringify(saved));`,
          new URL('../../packages/adapters/storybook/storage.ts', import.meta.url).href,
          reader,
          JSON.stringify(build),
          JSON.stringify(inventory),
        ],
        { env: { ...process.env, LATTICE_HOME: reader } },
      );
      return JSON.parse(stdout);
    }
    assert.deepEqual(await readInFreshProcess(), first);

    // Substitute another valid move list while retaining the first revision's stored digest.
    const changed = await database((client) =>
      client.query(
        `UPDATE lattice.documents SET body=jsonb_set(body, '{draft,moves}', $3::jsonb)
       WHERE run_id=$1 AND kind='layout-review' AND record_key=$2`,
        [runId, build.buildId + '/revision-1', JSON.stringify(updated.moves)],
      ),
    );
    assert.equal(changed.rowCount, 1);
    await assert.rejects(readInFreshProcess(), /Draft receipt does not match/);
    await activateReviewedBuild(
      writer,
      { ...build, buildId: 'build-2', commit: 'b'.repeat(40) },
      inventory,
    );
    await assert.rejects(readInFreshProcess(), /reviewed build or enrolled target has changed/);
  },
);
