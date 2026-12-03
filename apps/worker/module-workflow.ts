import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest, verifyResult } from '../../packages/contracts/agents/index.ts';
import type { WorkOrder } from '../../packages/contracts/agents/index.ts';
import { assignment } from '../../packages/orchestration/assignment.ts';
import type { Run, State, ModuleInput } from '../../packages/orchestration/run.ts';
import type { Revision } from '../../packages/orchestration/revisions.ts';
import { promoteCandidate } from '../../packages/adapters/agents/candidate.ts';
import { reviewAndBuild } from './build.ts';
import { sources, refs, dispatch, coordinatorWorkflow } from './assigned-agent.ts';
import { logTransition, save, waitForCommand } from './questions.ts';

async function processModule(
  run: Run,
  module: ModuleInput,
  timeout: number,
  revision: Revision | null = null,
): Promise<State> {
  const state: State = {
    runId: run.id,
    moduleId: module.id,
    phase: 'interpret-artifacts',
    status: 'working',
    dialogue: [],
    decisions: revision?.decisions ?? [],
    outputs: [],
    evidence: [],
    timeouts: 0,
    generation: revision?.generation ?? 0,
    priorCandidate: revision?.base,
  };
  const phases = [
    'interpret-artifacts',
    'inspect-cms',
    'specify-module',
    ...(module.implementation ? ['implement-module-and-stories'] : []),
    ...(module.tests ? ['write-unit-tests'] : []),
  ];
  let attempt = 0;
  for (const stage of phases) {
    state.phase = stage;
    delete state.correction;
    let corrections = 0;
    let attemptsWithoutDecision = 0;
    for (;;) {
      // The provisional order gives missing-input and configuration failures a scoped retry command.
      state.order = assignment(run, module, stage, [], state, ++attempt);
      try {
        if (stage === 'inspect-cms') {
          state.targetInspection = await DBOS.runStep(
            async () => {
              const { inspectConnection } = await import('../../packages/adapters/cms/registry.ts');
              return inspectConnection(run.target);
            },
            { name: 'inspect-enrolled-target' },
          );
        }
        const current = await DBOS.runStep(() => sources(run, module), { name: 'read-inputs' });
        const order = (state.order = assignment(run, module, stage, refs(current), state, attempt));
        state.status = 'working';
        await save(state);
        if (++attemptsWithoutDecision > 6)
          throw new Error('Assignment exhausted its dialogue budget; inspect the conversation and retry');
        const outcome = await DBOS.runStep(() => dispatch(run, module, order, state, false), {
          name: 'assigned-runner',
        });
        const result = verifyResult(order, outcome.result);
        if (
          state.dialogue.some(
            (m) =>
              m.result.deduplicationKey === result.deduplicationKey &&
              m.result.assignmentId === order.assignmentId,
          )
        )
          throw new Error('Duplicate result for this assignment');
        state.observed = outcome.observed;
        (state.executions ??= []).push({
          assignmentId: order.assignmentId,
          stage,
          configured: run.profiles[run.phases[stage]],
          observed: outcome.observed,
          usage: outcome.usage,
        });
        const latest = await DBOS.runStep(() => sources(run, module), { name: 'verify-inputs' });
        if (digest(refs(latest)) !== digest(order.inputs))
          throw new Error('Source revisions changed while the worker was running');
        if (result.status === 'blocked')
          throw new Error(result.detail || 'Worker could not complete this assignment');
        state.dialogue.push({
          from: 'specialist',
          to: result.status === 'ask-human' ? 'developer' : 'coordinator',
          result,
        });
        if (result.status === 'ask-peer') {
          const request: WorkOrder = {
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
            configured: run.profiles[run.phases.coordinate],
            observed: peer.observed,
            usage: peer.usage,
          });
          const reply = verifyResult(request, peer.result);
          if (reply.status !== 'accepted')
            throw new Error('Coordinator could not establish the requested evidence');
          state.dialogue.push({ from: 'coordinator', to: 'specialist', result: reply });
          await save(state);
          continue;
        }
        if (result.status === 'ask-human') {
          const key = digest({
            assignmentId: order.assignmentId,
            inputDigest: order.inputDigest,
            questions: result.questions,
          });
          state.pending = {
            digest: key,
            questions: result.questions,
            answerCommand:
              'lattice run answer ' +
              run.id +
              ' --module ' +
              module.id +
              ' --assignment ' +
              order.assignmentId +
              ' --stage ' +
              stage +
              ' --question-digest ' +
              key +
              ' --stdin',
          };
          state.status = 'pending';
          await save(state);
          await logTransition(state, 'waiting-for-developer', key);
          await waitForCommand(state, run, module, timeout);
          attemptsWithoutDecision = 0;
          continue;
        }
        if (stage === 'specify-module') {
          state.specification = await DBOS.runStep(
            async () => {
              const { validateSpecification, publishSpecification } =
                await import('../../packages/engines/specification/index.ts');
              const spec = await validateSpecification(run.id, JSON.parse(result.outputs[0].content));
              for (const requirement of spec.requirements)
                for (const ref of requirement.evidence) {
                  if (
                    !order.inputs.some(
                      (item) =>
                        item.id === ref.artifactId &&
                        item.revision === ref.revision &&
                        item.locator === ref.locator,
                    )
                  )
                    throw new Error('Specification cites evidence outside the assigned inputs');
                }
              return publishSpecification(run.id, module.id, spec);
            },
            { name: 'verify-module-spec' },
          );
        }
        if (stage === 'implement-module-and-stories' || stage === 'write-unit-tests') {
          const sealed = outcome.sealed;
          if (!sealed) throw new Error('Writer returned no candidate revision');
          state.candidate = await DBOS.runStep(
            async () => promoteCandidate(sealed.attempt, sealed.candidate, order),
            { name: 'accept-owned-candidate' },
          );
        }
        for (const output of result.outputs) {
          const revision =
            stage === 'specify-module'
              ? state.specification!.revision
              : stage === 'implement-module-and-stories' || stage === 'write-unit-tests'
                ? state.candidate!
                : digest(output.content);
          state.outputs.push({ ...output, reportedRevision: output.revision, revision });
        }
        state.evidence = result.evidence;
        await save(state);
        break;
      } catch (error) {
        const reason = (error as Error).message;
        if (
          corrections < 1 &&
          /Invalid v1 worker result|Invalid module spec|Specification cites|Accepted result|Output outside assignment|Evidence locator outside|Superseded or mismatched worker result|not valid JSON|Unexpected token/.test(
            reason,
          )
        ) {
          corrections++;
          state.correction = reason.slice(0, 1800);
          await logTransition(state, 'result-rejected', attempt);
          continue;
        }
        state.status = 'blocked';
        state.reason = reason;
        await save(state);
        await waitForCommand(state, run, module, timeout);
        attemptsWithoutDecision = 0;
      }
    }
  }
  if (state.candidate) {
    state.phase = 'review-implementation';
    state.order = { ...state.order!, stage: state.phase };
    for (;;) {
      try {
        const build = await DBOS.runStep(() => reviewAndBuild(run, state, module), {
          name: 'verify-review-and-build',
        });
        state.deliveryHead = build.commit;
        break;
      } catch (error) {
        state.status = 'blocked';
        state.reason = (error as Error).message;
        await save(state);
        await waitForCommand(state, run, module, timeout);
      }
    }
  }
  state.status = 'accepted';
  await save(state);
  await logTransition(state, 'accepted', state.candidate ?? state.specification!.revision);
  return state;
}
export const moduleWorkflow = DBOS.registerWorkflow(processModule, { name: 'lattice-module' });
