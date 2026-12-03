import test from 'node:test';
import assert from 'node:assert/strict';
import { initialDraft, movePlacement, validateLayout } from './index.ts';
import { inventory } from './fixtures/field-notes.ts';
import { compileContract } from '../../contracts/validate.ts';
import { layoutDraftSchema } from '../../contracts/layout/schema.ts';

test('a submission must identify its placement and use a numeric sibling position', () => {
  const check = compileContract(layoutDraftSchema);
  const base = initialDraft(inventory);
  const move = { uid: 'coast', fromSlotId: 'left', toSlotId: 'right', position: 0 };
  assert.ok(check({ ...base, moves: [move] }));
  assert.equal(check({ ...base, moves: [{ ...move, uid: undefined }] }), false);
  assert.equal(check({ ...base, moves: [{ ...move, position: '0' }] }), false);
  const protectedMove = { ...base, moves: [{ ...move, uid: 'footer', fromSlotId: 'footer' }] };
  assert.ok(check(protectedMove));
  assert.throws(() => validateLayout(inventory, protectedMove), /Removal is unavailable/);
});
test('replayed moves keep datasource bindings, reject cycles, stale identity and shifting a fixed sibling', () => {
  const draft = movePlacement(inventory, initialDraft(inventory), 'coast', 'right', 0);
  assert.deepEqual(validateLayout(inventory, draft).get('right'), ['coast']);
  assert.equal(inventory.placements.find((p) => p.uid === 'coast')!.datasourceId, 'data-coast');
  assert.throws(() => validateLayout({ ...inventory, baseRevision: 'edited' }, draft), /baseRevision/);
  const fixed = structuredClone(inventory);
  fixed.placements.find((p) => p.uid === 'ridge')!.fixed = true;
  assert.throws(() => validateLayout(fixed, draft), /Fixed position/);
  const nested = structuredClone(inventory);
  nested.slots.find((s) => s.id === 'right')!.parentUid = 'coast';
  assert.throws(() => validateLayout(nested, draft), /cycle/);
  nested.slots.find((s) => s.id === 'left')!.parentUid = 'coast';
  assert.throws(() => validateLayout(nested, initialDraft(nested)), /cycle/);
});
