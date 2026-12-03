import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest, verifyResult } from '../../packages/contracts/agents/index.ts';
import type { WorkOrder, WorkerResult } from '../../packages/contracts/agents/index.ts';
import { phaseProfile } from '../../packages/orchestration/run.ts';
import type { ModuleInput, Run, State } from '../../packages/orchestration/run.ts';
import { consultationOrder, pendingAfterConsultation } from '../../packages/orchestration/spec-consultation.ts';
import { coordinatorWorkflow, refs, sources } from './assigned-agent.ts';

export async function consultPeer(run: Run, module: ModuleInput, order: WorkOrder, state: State, result: WorkerResult, consulting: boolean) {
  const request: WorkOrder = consulting ? consultationOrder(order, result.questions) : {
    ...order,
    stage: 'coordinate',
    assignmentId: 'peer-' + digest(order).slice(0, 24),
    objective: result.questions.map((q) => q.prompt).join('\n'),
    ownedOutputs: ['source-reply.json'],
    expectedResult: 'Return evidence and an answer to the specialist. Use supplied sources.',
  };
  const coordinator = await DBOS.startWorkflow(coordinatorWorkflow, {
    workflowID: DBOS.workflowID + '.' + request.assignmentId,
  })(run, module, request, state);
  const peer = await coordinator.getResult();
  state.executions!.push({
    assignmentId: request.assignmentId,
    stage: request.stage,
    configured: phaseProfile(run, module, request.stage),
    observed: peer.observed,
    usage: peer.usage,
  });
  const reply = verifyResult(request, peer.result);
  if (reply.status !== 'accepted')
    throw new Error('Coordinator could not establish the requested evidence');
  let pendingQuestions = result.questions;
  if (consulting) {
    const afterPeer = await DBOS.runStep(() => sources(run, module), { name: 'verify-consultation-inputs' });
    if (digest(refs(afterPeer)) !== digest(order.inputs)) throw new Error('Source revisions changed during consultation');
    pendingQuestions = pendingAfterConsultation(result.questions, reply);
  }
  state.dialogue.push({ from: 'coordinator', to: 'specialist', result: reply });
  return pendingQuestions;
}
