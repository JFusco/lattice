import { describe, expect, it } from 'vitest';
import { consultationOrder, pendingAfterConsultation } from '../../packages/orchestration/spec-consultation.ts';
import { assembleSpecification, validateDraft } from '../../packages/engines/specification/authorship.ts';
import type { WorkOrder, WorkerResult } from '../../packages/contracts/agents/index.ts';

const inputs = [{ id: 'brief', revision: 'v1', locator: 'section 1' }];
const evidence = [{ artifactId: 'brief', revision: 'v1', locator: 'section 1' }];
const questions = [{ id: 'label', prompt: 'Which label?', options: [], complexity: 'routine' as const },
  { id: 'order', prompt: 'Which order?', options: [] }];
const order: WorkOrder = { version: 1, stage: 'write-functional-spec', inputs, runId: 'r', moduleId: 'm',
  assignmentId: 'a', expectedResult: 'Functional document', objective: 'Write a spec', permittedTools: [], ownedOutputs: ['m.functional.json'], inputDigest: '0'.repeat(64) };
function reply(findings: unknown[]): WorkerResult {
  return { ...order, status: 'accepted', evidence: inputs, detail: '', questions: [], deduplicationKey: 'reply',
    outputs: [{ path: 'source-reply.json', revision: 'v1', content: JSON.stringify(findings) }] };
}
const resolved = { questionId: 'label', outcome: 'resolved', explanation: 'Use the label from the brief.', citations: [0] };
const open = { questionId: 'order', outcome: 'needs-decision', explanation: 'The brief gives two orders.', citations: [0] };
describe('Spec consultations', () => {
  it('pins the stronger profile for mixed batches and binds the request to the questions', () => {
    expect(consultationOrder(order, questions).stage).toBe('consult-complex');
    expect(consultationOrder(order, [questions[0]]).stage).toBe('consult-routine');
    expect(consultationOrder(order, questions).inputDigest).not.toBe(consultationOrder(order, [questions[0]]).inputDigest);
  });
  it('sends only unresolved decisions to the developer with the consultant’s explanation', () => {
    const pending = pendingAfterConsultation(questions, reply([open, resolved]));
    expect(pending.map(q => q.id)).toEqual(['order']);
    expect(pending[0].prompt).toContain(open.explanation);
  });
  it('rejects missing questions and answers with absent or invalid evidence', () => {
    for (const findings of [[open], [open, open], [open, { ...resolved, citations: [] }], [open, { ...resolved, citations: [1] }]])
      expect(() => pendingAfterConsultation(questions, reply(findings))).toThrow();
  });
});

it('keeps the functional revision intact and requires coverage grounded in each section', () => {
  const draft = validateDraft({ name: 'Cards', overview: 'A list of cards.', sections: [{ id: 'order', heading: 'Card order',
    behavior: 'Follow author order.', evidence }], fields: [], mapping: { decision: 'new', component: 'Cards', renderingId: null, reason: 'New module.' } }, inputs);
  const item = { id: 'AC-1', behavior: 'Moving a card updates its display position.', evidence, verification: ['browser'], sectionId: 'order', category: 'Rendering and display' };
  expect(assembleSpecification(draft, [item]).sections).toEqual(draft.sections);
  expect(() => assembleSpecification(draft, [{ ...item, sectionId: 'unknown' }])).toThrow();
  expect(() => assembleSpecification(draft, [{ ...item, evidence: [{ ...evidence[0], revision: 'old' }] }])).toThrow();
  expect(() => validateDraft(draft, [])).toThrow();
});
