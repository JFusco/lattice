import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDirectory } from '../../contracts/private.ts';
import { enrollTarget, syntheticTarget } from '../../adapters/cms/targets.ts';
import {
  SyntheticCms,
  checkDefinition,
  type Definition,
  type Operation,
  type Page,
  type PublishReceipt,
} from '../../adapters/cms/synthetic-cms.ts';
import { createLayoutReviewServer } from '../../adapters/storybook/worker.ts';
import { type ReviewBuild } from '../../adapters/storybook/storage.ts';
import { initialDraft, movePlacement, type LayoutInventory } from '../composition/index.ts';
import { prepareSyntheticPage, runSyntheticDelivery } from './synthetic-delivery.ts';

async function fixture(t: TestContext) {
  const prev = process.env.LATTICE_HOME;
  const home = await mkdtemp(join(tmpdir(), 'lattice-provider-'));
  process.env.LATTICE_HOME = home;
  t.after(async () => {
    if (prev === undefined) delete process.env.LATTICE_HOME;
    else process.env.LATTICE_HOME = prev;
    await rm(home, { recursive: true, force: true });
  });
  const target = syntheticTarget('sample');
  enrollTarget(target);
  const build: ReviewBuild = {
    runId: 'run',
    target: 'sample',
    commit: 'sample-commit',
    buildId: 'sample-build',
    storybookDir: home,
  };
  return { target, build };
}

// Use the same private origin, session and revision-specific routes as the Arrange layout control.
async function selectThroughEditor(inventory: LayoutInventory, build: ReviewBuild) {
  const editor = createLayoutReviewServer({ directory: runDirectory(build.runId), inventory, build });
  await editor.ready;
  await new Promise<void>((resolve) => editor.server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = editor.server.address();
    if (!addr || typeof addr === 'string') throw new Error('No local editor.');
    const origin = 'http://127.0.0.1:' + addr.port;
    const grant = await fetch(origin + '/session/' + editor.issueSession(), { redirect: 'manual' });
    const cookie = grant.headers.get('set-cookie')!.split(';')[0];
    const headers = { cookie, origin, 'content-type': 'application/json' };
    const session = await (await fetch(origin + '/layout-session', { headers })).json();
    const left = inventory.slots.find((s) => s.id === 'left')!;
    const first = movePlacement(session.inventory, initialDraft(inventory), left.order[0], 'right', 0);
    const selected = movePlacement(inventory, first, left.order[1], 'right', 0);
    const root = origin + '/runs/' + build.runId + '/layout-drafts';
    const save = await fetch(root, {
      method: 'POST',
      headers,
      body: JSON.stringify({ draft: selected, previousRevision: 0 }),
    });
    assert.equal(save.status, 201);
    const receipt = await save.json();
    const other = await fetch(root, {
      method: 'POST',
      headers,
      body: JSON.stringify({ draft: first, previousRevision: 1 }),
    });
    assert.equal(other.status, 201);
    const read = await fetch(root + '/' + receipt.id + '/1', { headers });
    assert.deepEqual((await read.json()).draft, selected);
    const chosen = await fetch(root + '/' + receipt.id + '/1/select', {
      headers,
      method: 'POST',
      body: '{}',
    });
    assert.equal(chosen.status, 200);
    return receipt;
  } finally {
    await new Promise<void>((resolve) => editor.server.close(() => resolve()));
  }
}

test('lost insertion acknowledgement reconciles its original UID and both native datasources; ambiguous outcome issues no further insertion', async (t) => {
  const { target } = await fixture(t);
  for (const ambiguous of [false, true]) {
    const name = ambiguous ? 'ambiguous' : target.name;
    if (ambiguous) enrollTarget(syntheticTarget(name));
    let accepted: string | undefined;
    const run = ambiguous ? 'other' : 'run';
    await assert.rejects(
      prepareSyntheticPage(run, name, {
        afterAccept: (operation, cms) => {
          if (!operation.endsWith('/insert-first')) return;
          const evidence = cms.store.read<Operation<{ uid: string }>>('op/' + operation)!;
          accepted = evidence.result.uid;
          if (ambiguous) cms.store.set('op/' + operation, { ...evidence, status: 'unknown' });
          throw new Error('Acknowledgement lost');
        },
      }),
      /Acknowledgement lost/,
    );
    assert.ok(accepted);
    if (ambiguous) {
      await assert.rejects(prepareSyntheticPage(run, name), /Ambiguous/);
      const provider = new SyntheticCms(syntheticTarget(name));
      try {
        assert.equal(provider.get<Page>('page').inventory.placements.filter((p) => !p.fixed).length, 1);
        assert.equal(provider.store.read('op/' + run + '/insert-second'), undefined);
        assert.equal(provider.store.read('op/' + run + '/publish'), undefined);
      } finally {
        provider.close();
      }
    } else {
      const recovered = await prepareSyntheticPage(run, name);
      assert.equal(recovered.slots.find((s) => s.id === 'left')!.order[0], accepted);
      assert.deepEqual(recovered.slots.find((s) => s.id === 'right')!.order, []);
      assert.equal(new Set(recovered.placements.filter((p) => !p.fixed).map((p) => p.datasourceId)).size, 2);
    }
  }
});

test('an editor save between the final read and conditional layout write conflicts and remains intact', async (t) => {
  const { target, build } = await fixture(t);
  const inventory = await prepareSyntheticPage('run', target.name);
  await selectThroughEditor(inventory, build);
  await assert.rejects(
    runSyntheticDelivery(
      'run',
      target.name,
      { build },
      {
        beforeLayout: () => {
          const editor = new SyntheticCms(target);
          try {
            editor.editorSavePage('Independent revision');
          } finally {
            editor.close();
          }
        },
      },
    ),
    /baseRevision/,
  );
  const cms = new SyntheticCms(target);
  try {
    assert.equal(cms.get<Page>('page').title, 'Independent revision');
    assert.equal(cms.store.read('op/run/publish'), undefined);
    assert.deepEqual(cms.get<Page>('page').inventory.slots, inventory.slots);
  } finally {
    cms.close();
  }
});

test('a staged cross-column layout rolls back and a resumed exact-revision publication preserves later editor saves', async (t) => {
  const { target, build } = await fixture(t);
  const inventory = await prepareSyntheticPage('run', target.name);
  const selected = await selectThroughEditor(inventory, build);
  let jobId: string | undefined;
  await assert.rejects(
    runSyntheticDelivery(
      'run',
      target.name,
      { build },
      {
        afterStagedSlot: (slot) => {
          if (slot === 'left') throw new Error('Worker stopped after staging first column');
        },
      },
    ),
    /Worker stopped/,
  );
  const provider = new SyntheticCms(target);
  try {
    assert.deepEqual(provider.get<Page>('page').inventory, inventory);
    assert.equal(provider.store.read('op/run/publish'), undefined);
    const def = provider.get<Definition>('definition');
    assert.deepEqual(provider.register('editable-heading-v1'), def);
    assert.throws(() => provider.register('conflicting-spec'), /conflicts/);
    assert.throws(
      () => checkDefinition({ ...def, headingField: { ...def.headingField, templateId: inventory.pageId } }),
      /does not belong/,
    );
    await assert.rejects(
      runSyntheticDelivery(
        'run',
        target.name,
        { build },
        {
          afterAccept: (op, cms) => {
            if (op === 'run/publish') {
              jobId = cms.get<Operation<PublishReceipt>>('op/run/publish').result.jobId;
              throw new Error('Lost publish acknowledgement');
            }
          },
        },
      ),
      /Lost publish/,
    );
    const body = inventory.placements.filter((p) => !p.fixed);
    const originalPage = provider.get<Page>('page');
    provider.store.transaction(() => provider.editorSaveHeading(body[0].datasourceId, 'Later queued edit'));
    assert.equal(provider.get<Page>('page').revision, originalPage.revision);
    provider.editorSavePage('Later page title');
    const result = await runSyntheticDelivery('run', target.name, { build });
    assert.equal(result.status, 'verified');
    assert.deepEqual(result.selection, selected);
    assert.equal(result.publish.jobId, jobId);
    assert.equal(result.confirmation.page.title, 'Sample page');
    assert.ok(result.confirmation.datasources.every((item) => item.heading !== 'Later queued edit'));
    assert.equal(provider.snapshot().datasources[0].heading, 'Later queued edit');
    assert.equal(provider.snapshot().page.title, 'Later page title');
    assert.deepEqual(result.confirmation.page.inventory.slots.find((s) => s.id === 'right')!.order, [
      body[1].uid,
      body[0].uid,
    ]);
    const staleDelivery = await runSyntheticDelivery(
      'run',
      target.name,
      { build },
      { beforeVerify: (hosts) => hosts.delivery.set('route', provider.snapshot()) },
    );
    assert.deepEqual(staleDelivery.verification.stale, ['Delivery']);
    const staleApp = await runSyntheticDelivery(
      'run',
      target.name,
      { build },
      {
        beforeVerify: (hosts) => {
          const staged = hosts.staging.read<{ deployment: { commit: string } }>('route')!;
          staged.deployment.commit = 'old-commit';
          hosts.staging.set('route', staged);
        },
      },
    );
    assert.deepEqual(staleApp.verification.stale, ['staging deployment']);
  } finally {
    provider.close();
  }
});

test('page and datasource races publish their independently confirmed revisions, including after a layout acknowledgement is lost', async (t) => {
  const { target, build } = await fixture(t);
  for (const kind of ['page', 'datasource'] as const) {
    const runId = 'revision-' + kind;
    const name = target.name + '-' + kind;
    const connection = syntheticTarget(name);
    enrollTarget(connection);
    const revisionBuild = { ...build, runId, target: name };
    const base = await prepareSyntheticPage(runId, name);
    await selectThroughEditor(base, revisionBuild);
    await assert.rejects(
      runSyntheticDelivery(
        runId,
        name,
        { build: revisionBuild },
        {
          afterAccept: (op) => {
            if (op.endsWith('/layout')) throw new Error('Layout acknowledgement lost.');
          },
        },
      ),
      /Layout acknowledgement lost/,
    );
    const editor = new SyntheticCms(connection);
    try {
      const savedPage = editor.get<Page>('page');
      const original = savedPage.inventory.baseRevision;
      const first = base.placements.find((p) => !p.fixed)!.datasourceId;
      const result = await runSyntheticDelivery(
        runId,
        name,
        { build: revisionBuild },
        {
          afterConfirm: () => {
            if (kind === 'page') editor.editorSavePage('Changed during confirmation');
          },
          afterEnqueue: () => {
            if (kind === 'datasource')
              editor.store.transaction(() => editor.editorSaveHeading(first, 'Changed while queued'));
          },
        },
      );
      assert.equal(result.status, 'verified');
      assert.equal(result.confirmation.page.inventory.baseRevision, original);
      assert.equal(result.publish.pageRevision, savedPage.revision);
      const current = editor.snapshot();
      if (kind === 'page') {
        assert.equal(current.page.title, 'Changed during confirmation');
        assert.equal(result.confirmation.page.title, 'Sample page');
        assert.notEqual(current.page.revision, result.publish.pageRevision);
      } else {
        assert.equal(current.page.revision, result.publish.pageRevision);
        const data = current.datasources.find((d) => d.id === first)!;
        assert.equal(data.heading, 'Changed while queued');
        assert.notEqual(data.revision, result.publish.datasourceRevisions[first]);
      }
    } finally {
      editor.close();
    }
  }
});
