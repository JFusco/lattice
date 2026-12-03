import { expect, test, vi } from 'vitest';
import type { Run, State } from '../../packages/orchestration/run.ts';
import { assignment } from '../../packages/orchestration/assignment.ts';
import { finishCandidate } from '../../apps/worker/finish-candidate.ts';
import { reviewStarter, buildReviewedStarter } from '../../apps/worker/build.ts';
import { save, waitForCommand } from '../../apps/worker/questions.ts';

vi.mock('@dbos-inc/dbos-sdk', () => ({ DBOS: { runStep: (work: () => unknown) => work() } }));
vi.mock('../../apps/worker/build.ts', () => ({ reviewStarter: vi.fn(), buildReviewedStarter: vi.fn() }));
vi.mock('../../apps/worker/questions.ts', () => ({ save: vi.fn(), waitForCommand: vi.fn() }));

test('review and build publish their active assignments before work, and a build retry reuses the review', async () => {
  const module = {
    id: 'intro',
    objective: 'Build the introduction.',
    implementation: ['intro.tsx'],
    tests: ['intro.test.tsx'],
  };
  const run: Run = {
    id: 'demo',
    mode: 'synthetic',
    version: 'v1',
    fallback: 'none',
    target: 'demo',
    profiles: {},
    phases: {},
    modules: [module],
  };
  const state: State = {
    runId: run.id,
    moduleId: module.id,
    candidate: 'a'.repeat(40),
    phase: 'write-unit-tests',
    status: 'working',
    decisions: [],
    dialogue: [],
    outputs: [],
    evidence: [],
    timeouts: 0,
    observed: { runner: 'codex', model: 'unreported', effort: 'unreported' },
  };
  state.order = assignment(run, module, state.phase, [], state, 1);

  let published: State;
  vi.mocked(save).mockImplementation(async (s) => {
    published = structuredClone(s);
  });
  const review = { head: 'b'.repeat(40), helperRun: 'fixture-review' };
  vi.mocked(reviewStarter).mockImplementation(async () => {
    expect(published).toMatchObject({
      phase: 'review-implementation',
      status: 'working',
      order: { stage: 'review-implementation' },
    });
    expect(published.observed).toBeUndefined();
    return review;
  });
  const checked = {
    commit: review.head,
    runId: run.id,
    target: run.target,
    candidate: state.candidate!,
    helperRun: review.helperRun,
    buildId: 'build-1',
    storybookDir: 'stories',
    applicationDir: '.next',
  };
  vi.mocked(buildReviewedStarter)
    .mockImplementationOnce(async () => {
      expect(published).toMatchObject({
        phase: 'build-reviewed-starter',
        status: 'working',
        order: { stage: 'build-reviewed-starter' },
      });
      throw new Error('Build interrupted');
    })
    .mockResolvedValueOnce(checked);
  let failedAssignment = '';
  vi.mocked(waitForCommand).mockImplementation(async (s) => {
    expect(published).toMatchObject({
      phase: 'build-reviewed-starter',
      status: 'blocked',
      reason: 'Build interrupted',
    });
    failedAssignment = s.order!.assignmentId;
    delete s.reason;
  });
  await finishCandidate(run, state, module, 1);
  expect(state.order!.assignmentId).not.toEqual(failedAssignment);
  expect(reviewStarter).toHaveBeenCalledTimes(1);
  expect(buildReviewedStarter).toHaveBeenCalledTimes(2);
  expect(vi.mocked(buildReviewedStarter).mock.calls.map((call) => call[3])).toEqual([review, review]);
  expect(state.deliveryHead).toEqual(checked.commit);
});
