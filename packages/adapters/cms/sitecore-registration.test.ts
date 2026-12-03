import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { RecordStore } from './record-store.ts';
import { applyDefinition, definitionFromPlan } from './sitecore-registration.ts';

test('native registration only creates within the reviewed definition and verifies field ownership before accepting a repeat', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'lattice-registration-'));
  const ledger = new RecordStore(join(folder, 'intents.sqlite'));
  t.after(async () => {
    ledger.close();
    await rm(folder, { recursive: true, force: true });
  });
  const template = '/sitecore/templates/Project/Sample/Field Note';
  const rendering = '/sitecore/layout/Renderings/Project/Sample/Field Note';
  const types = '/sitecore/templates/Foundation/JavaScript Services/Json Rendering';
  const bindings = [
    { name: 'componentName', value: 'FieldNote' },
    { name: 'Datasource Template', value: template },
    { name: 'Datasource Location', value: './Data' },
  ];
  const plan = {
    ops: [
      { kind: 'ensureTemplate', targetPath: template },
      { kind: 'ensureRendering', targetPath: rendering },
      {
        kind: 'configureField',
        fieldPath: template + '/Content/Heading',
        set: {
          variables: {
            input: {
              fields: [
                { name: 'Title', value: 'Heading' },
                { name: 'Type', value: 'Single-Line Text' },
              ],
            },
          },
        },
      },
      {
        kind: 'setRenderingBindings',
        targetPath: rendering,
        always: { variables: { input: { fields: bindings } } },
      },
    ],
  };
  const def = definitionFromPlan(plan);
  assert.throws(
    () => definitionFromPlan({ ops: [...plan.ops, { kind: 'add-shared-placeholder' }] }),
    /separately qualified/,
  );
  const grant = {
    runId: 'run',
    moduleId: 'field-note',
    manifestDigest: 'a'.repeat(64),
    planDigest: 'b'.repeat(64),
    provisionerRevision: 'c'.repeat(40),
    principal: 'author',
    approvalDigest: 'd'.repeat(64),
  };
  for (const lose of [false, true]) {
    const db = new Map<
      string,
      { itemId: string; path: string; template: { templateId: string }; f0?: { value: string } }
    >();
    const add = (path: string, templateId = randomUUID()) => {
      const record = { path, itemId: randomUUID(), template: { templateId } };
      db.set(path, record);
      return record;
    };
    add(posix.dirname(template));
    add(posix.dirname(rendering));
    const type = add(types);
    let foreign = false;
    const writes: string[] = [];
    const query = async (q: string, vars: Record<string, unknown>) => {
      if (q.startsWith('query Definition')) return { item: db.get(String(vars.path)) ?? null };
      if (q.startsWith('query Owner'))
        return {
          itemTemplate: {
            templateId: db.get(template)!.itemId,
            ownFields: {
              pageInfo: { hasNextPage: false },
              nodes: [
                {
                  templateFieldId: foreign ? randomUUID() : db.get(def.fields[0].path)!.itemId,
                  name: 'Heading',
                  type: 'Single-Line Text',
                },
              ],
            },
          },
        };
      writes.push(q.split('(')[0]);
      if (q.startsWith('mutation Definition')) {
        const created = add(template);
        const field = add(def.fields[0].path);
        db.set(field.path, { ...field, f0: { value: '' } });
        if (lose) throw new Error('Lost acknowledgement.');
        return { createItemTemplate: { itemTemplate: { templateId: created.itemId } } };
      }
      if (q.startsWith('mutation FieldTitle')) {
        const field = db.get(def.fields[0].path)!;
        field.f0 = { value: 'Heading' };
        return { updateItem: { item: { itemId: field.itemId } } };
      }
      if (q.startsWith('mutation Rendering')) {
        const render = add(rendering, type.itemId);
        Object.assign(render, Object.fromEntries(bindings.map((b, i) => ['f' + i, { value: b.value }])));
        return { createItem: { item: { itemId: render.itemId } } };
      }
      throw new Error('Unexpected operation.');
    };
    const env = lose ? 'interrupted' : 'staging';
    if (lose) {
      await assert.rejects(applyDefinition(def, grant, env, query, ledger), /Lost ack/);
      await assert.rejects(applyDefinition(def, grant, env, query, ledger), /reconciliation/);
      assert.deepEqual(writes, ['mutation Definition']);
    } else {
      const result = await applyDefinition(def, grant, env, query, ledger);
      assert.equal(result.disposition, 'registered');
      assert.equal(result.fields[0].templateId, result.templateId);
      assert.equal((await applyDefinition(def, grant, env, query, ledger)).disposition, 'existing');
      foreign = true;
      await assert.rejects(applyDefinition(def, grant, env, query, ledger), /does not belong/);
      assert.deepEqual(writes, ['mutation Definition', 'mutation FieldTitle', 'mutation Rendering']);
    }
  }
});
