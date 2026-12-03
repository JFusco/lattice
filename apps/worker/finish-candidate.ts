import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest } from '../../packages/contracts/agents/index.ts';
import type { Run, State, ModuleInput } from '../../packages/orchestration/run.ts';
import { reviewStarter, buildReviewedStarter } from './build.ts';
import { save, waitForCommand } from './questions.ts';

export async function finishCandidate(run: Run, state: State, module: ModuleInput, timeout: number) {
  let attempt = 0;
  async function finishStage<T>(
    stage: 'review-implementation' | 'build-reviewed-starter',
    head: string,
    execute: () => Promise<T>,
  ): Promise<T> {
    const review = stage === 'review-implementation';
    const inputDigest = digest([
      state.candidate,
      head,
      state.generation,
      state.specification?.revision,
      run.checks,
      stage,
    ]);
    for (;;) {
      state.phase = stage;
      state.status = 'working';
      delete state.observed;
      state.order = {
        ...state.order!,
        stage,
        inputDigest,
        assignmentId: 'attempt-' + digest([run.id, module.id, inputDigest, ++attempt]).slice(0, 24),
        permittedTools: review ? ['review-helper'] : ['pnpm', 'git'],
        ownedOutputs: review
          ? [...module.implementation!, ...(module.tests ?? [])]
          : [state.generation ? 'reviewed-build-' + state.generation + '.json' : 'reviewed-build.json'],
        expectedResult: review
          ? 'Independently verified Git head'
          : 'Checked build receipt with the Claude, Figma and browser evidence for the preview',
      };
      await save(state);
      try {
        return await DBOS.runStep(execute, { name: stage });
      } catch (error) {
        state.status = 'blocked';
        state.reason = (error as Error).message;
        await save(state);
        await waitForCommand(state, run, module, timeout);
      }
    }
  }
  const review = await finishStage('review-implementation', state.candidate!, () =>
    reviewStarter(run, state, module),
  );
  const build = await finishStage('build-reviewed-starter', review.head, () =>
    buildReviewedStarter(run, state, module, review),
  );
  state.deliveryHead = build.commit;
}
