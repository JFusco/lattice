import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  activateReviewedBuild,
  prepareReview,
  readSelectedLayout,
  saveLayout,
  selectLayout,
} from './storage.ts';
import { inventory } from '../../engines/composition/fixtures/field-notes.ts';
import { initialDraft, movePlacement } from '../../engines/composition/index.ts';

test('drafts survive restart, simultaneous saves preserve a revision, and replacing a reviewed build invalidates its selections', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'lattice-drafts-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const build = {
    runId: 'run-' + randomUUID(),
    target: inventory.target,
    buildId: 'build1',
    commit: 'app1',
    storybookDir: directory,
  };
  await prepareReview(directory, build, inventory);
  await assert.rejects(prepareReview(directory, build, { ...inventory, pageId: 'another-page' }), /pageId/);
  const draft = movePlacement(inventory, initialDraft(inventory), 'coast', 'right', 0);
  const saves = await Promise.allSettled([
    saveLayout(directory, build, inventory, draft, 0),
    saveLayout(directory, build, inventory, draft, 0),
  ]);
  assert.equal(saves.filter((s) => s.status === 'fulfilled').length, 1);
  const { receipt } = (
    saves.find((s) => s.status === 'fulfilled') as PromiseFulfilledResult<
      Awaited<ReturnType<typeof saveLayout>>
    >
  ).value;
  await saveLayout(directory, build, inventory, movePlacement(inventory, draft, 'ridge', 'right', 1), 1);
  await selectLayout(directory, build, inventory, receipt.id, 1);
  await prepareReview(directory, build, inventory);
  assert.deepEqual((await readSelectedLayout(directory, build, inventory)).draft, draft);
  const next = { ...build, buildId: 'build2', commit: 'app2' };
  await activateReviewedBuild(directory, next, inventory);
  await assert.rejects(readSelectedLayout(directory, build, inventory), /reviewed build/);
  await assert.rejects(prepareReview(directory, build, inventory), /reviewed build/);
  await assert.rejects(selectLayout(directory, next, inventory, receipt.id, 1), /Unknown draft/);
});
