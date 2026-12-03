import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest, checkAnswers, answerOrigin } from '../../packages/contracts/agents/index.ts';
import type { Run, State, ModuleInput } from '../../packages/orchestration/run.ts';
import { sources, refs } from './assigned-agent.ts';

type Command = {
  id: string;
  type: 'answer' | 'retry';
  assignmentId: string;
  stage: string;
  inputDigest: string;
  questionDigest?: string;
  payload?: unknown;
};
export type DecisionResponse = { accepted: boolean; receipt?: string; reason?: string };

export async function logTransition(state: State, status: string, sequence: string | number) {
  await DBOS.runStep(
    async () => {
      const { recordEvent } = await import('../../packages/orchestration/telemetry.ts');
      return recordEvent(state.runId, {
        id: digest([state.runId, state.moduleId, state.order?.assignmentId, status, sequence]),
        phase: state.phase,
        moduleId: state.moduleId,
        attempt: state.order!.assignmentId,
        status,
      });
    },
    { name: 'record-transition' },
  );
}
export async function save(state: State) {
  await DBOS.setEvent('state', state);
}
export async function waitForCommand(state: State, run: Run, module: ModuleInput, timeout: number) {
  while (true) {
    const command = await DBOS.recv<Command>('commands', { timeoutSeconds: timeout });
    if (!command) {
      state.timeouts++;
      if (state.timeouts === 1) await logTransition(state, 'question-timeout', state.timeouts);
      await save(state);
      continue;
    }
    const order = state.order;
    let response: DecisionResponse;
    let ready = false;
    try {
      if (
        !order ||
        command.assignmentId !== order.assignmentId ||
        command.stage !== state.phase ||
        command.inputDigest !== order.inputDigest
      )
        throw new Error('Superseded assignment');
      if (command.type === 'retry' && state.status === 'blocked') {
        response = { accepted: true, receipt: command.id };
        ready = true;
      } else {
        if (command.type !== 'answer' || !state.pending || state.pending.digest !== command.questionDigest)
          throw new Error('Question is no longer pending');
        const current = await DBOS.runStep(() => sources(run, module), { name: 'compare-answer-inputs' });
        if (digest(refs(current)) !== digest(order.inputs)) {
          state.status = 'blocked';
          state.reason = 'Source revisions changed; retry the assignment';
          delete state.pending;
          await save(state);
          throw new Error(state.reason);
        }
        const answers = checkAnswers(command.payload, state.pending.questions);
        const origin = answerOrigin(command.payload);
        if (
          origin === 'synthetic-fixture' &&
          state.targetInspection?.provider !== 'synthetic' &&
          run.mode !== 'synthetic'
        )
          throw new Error('Synthetic decisions require a synthetic target');
        state.decisions.push({
          origin,
          receipt: command.id,
          questionDigest: state.pending.digest,
          assignmentId: order.assignmentId,
          inputDigest: order.inputDigest,
          questions: state.pending.questions,
          answers,
        });
        response = { accepted: true, receipt: command.id };
        ready = true;
      }
    } catch (error) {
      response = { accepted: false, reason: (error as Error).message };
    }
    await DBOS.setEvent('receipt-' + command.id, response);
    if (ready) {
      await logTransition(state, command.type === 'answer' ? 'answered' : 'retried', command.id);
      delete state.pending;
      delete state.reason;
      state.status = 'working';
      await save(state);
      return;
    }
  }
}
