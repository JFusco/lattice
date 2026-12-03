import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moduleDocument } from './module-document.ts';

const evidence = [{ artifactId: 'brief', revision: 'v1', locator: 'paragraph 2' }];
const sources = [{ id: 'brief', revision: 'v1', locator: 'paragraph 2' }];
const body = {
  name: 'Summary', overview: 'A summary card.', fields: [], checks: ['Show the label.'],
  mapping: { decision: 'new', component: 'Card', renderingId: null, reason: 'Initial design.' },
  sections: [{ id: 'label', group: 'Component elements', heading: 'Label', behavior: 'Show the label.', evidence }],
  requirements: [{ id: 'AC-1', sectionId: 'label', category: 'Rendering and display', behavior: 'The card shows its label.', verification: ['browser'], evidence }],
};
test('module docs use a revision of their own and keep one source index across the spec and AC', () => {
  const doc = moduleDocument(body, body.name, sources);
  assert.deepEqual(doc.sources, evidence);
  assert.deepEqual(doc.groups[0].sections[0].citations, [1]);
  assert.deepEqual(doc.categories[0].criteria[0].citations, [1]);
  assert.notEqual(doc.revision, moduleDocument({ ...body, overview: 'A revised summary.' }, body.name, sources).revision);
});
test('module docs reject a wrong owner, stale source, missing section coverage and duplicate AC IDs', () => {
  assert.throws(() => moduleDocument(body, 'Other card', sources), /mismatched/);
  assert.throws(() => moduleDocument(body, body.name, [{ ...sources[0], revision: 'v2' }]), /unassigned source/);
  assert.throws(() => moduleDocument({ ...body, sections: [...body.sections, { ...body.sections[0], id: 'more' }] }, body.name, sources), /lacks acceptance criteria/);
  assert.throws(() => moduleDocument({ ...body, requirements: [...body.requirements, ...body.requirements] }, body.name, sources), /repeated criterion ID/);
});

test('only enrolled web references become links in a module document', () => {
  const document = (url: string) => moduleDocument(body, body.name, [{ ...sources[0], label: 'Design review', url }]);
  const page = 'https://example.org/wiki/pages/22';
  assert.deepEqual(document(page).sources[0], { ...evidence[0], label: 'Design review', url: page });
  for (const unsafe of ['file:///private/brief', 'private:fixture', 'javascript:test', 'https://user:password@example.org', page + '?token=x'])
    assert.deepEqual(document(unsafe).sources[0], { ...evidence[0], label: 'Design review' });
});
