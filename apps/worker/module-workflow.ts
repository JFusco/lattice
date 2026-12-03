import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest, verifyResult } from '../../packages/contracts/agents/index.ts';
import { assignment } from '../../packages/orchestration/assignment.ts';
import type { Run, State, ModuleInput } from '../../packages/orchestration/run.ts';
import { phaseProfile } from '../../packages/orchestration/run.ts';
import type { Revision } from '../../packages/orchestration/revisions.ts';
import { promoteCandidate } from '../../packages/adapters/agents/candidate.ts';
import { finishCandidate } from './finish-candidate.ts';
import { sources, refs, dispatch } from './assigned-agent.ts';
import { logTransition, save, waitForCommand } from './questions.ts';
import { assembleSpecification, validateDraft } from '../../packages/engines/specification/authorship.ts';
import { consultPeer } from './consult-peer.ts';
import { acceptSpecification, reuseSpecification } from './specification-source.ts';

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
  const authoring = Boolean(run.phases['write-functional-spec']) && !module.specificationSource;
  const phases = [
    ...(module.specificationSource ? [] : [{ stage: 'interpret-artifacts' }, { stage: 'inspect-cms' }]),
    ...(authoring ? [{ stage: 'write-functional-spec' }] : []),
    { stage: 'specify-module' },
    ...(module.implementationTasks?.map((task) => ({ stage: 'implement-module-and-stories', task })) ??
      (module.implementation ? [{ stage: 'implement-module-and-stories' }] : [])),
    ...(module.tests ? [{ stage: 'write-unit-tests' }] : []),
  ];
  let attempt = 0;
  for (const phase of phases) {
    const { stage } = phase;
    const task = 'task' in phase ? phase.task : undefined;
    state.phase = stage;
    if (task) state.taskId = task.id;
    else delete state.taskId;
    delete state.correction;
    let corrections = 0;
    let attemptsWithoutDecision = 0;
    for (;;) {
      // The provisional order gives missing-input and configuration failures a scoped retry command.
      state.order = assignment(run, module, stage, [], state, ++attempt, task);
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
        const order = (state.order = assignment(run, module, stage, refs(current), state, attempt, task));
        state.status = 'working';
        await save(state);
        if (stage === 'specify-module' && module.specificationSource) {
          const { body, record, inspection } = await DBOS.runStep(
            () => reuseSpecification(run, module, order.inputs),
            { name: 'reuse-verified-module-spec' },
          );
          state.targetInspection = inspection;
          state.specification = record;
          state.outputs.push({ path: order.ownedOutputs[0], revision: record.revision, content: JSON.stringify(body) });
          state.evidence = order.inputs;
          await save(state);
          break;
        }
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
          ...(task && { taskId: task.id }),
          configured: phaseProfile(run, module, stage, state.taskId),
          observed: outcome.observed,
          usage: outcome.usage,
        });
        const latest = await DBOS.runStep(() => sources(run, module), { name: 'verify-inputs' });
        if (digest(refs(latest)) !== digest(order.inputs))
          throw new Error('Source revisions changed while the worker was running');
        if (result.status === 'blocked')
          throw new Error(result.detail || 'Worker could not complete this assignment');
        const consulting = authoring && (stage === 'write-functional-spec' || stage === 'specify-module') &&
          (result.status === 'ask-human' || result.status === 'ask-peer');
        let pendingQuestions = result.questions;
        state.dialogue.push({
          from: 'specialist',
          to: result.status === 'ask-human' && !consulting ? 'developer' : 'coordinator',
          result: { ...result },
        });
        if (consulting || result.status === 'ask-peer') {
          pendingQuestions = await consultPeer(run, module, order, state, result, consulting);
          await save(state);
          if (!consulting || !pendingQuestions.length) continue;
        }
        if (consulting || result.status === 'ask-human') {
          const key = digest({
            assignmentId: order.assignmentId,
            inputDigest: order.inputDigest,
            questions: pendingQuestions,
          });
          state.pending = {
            digest: key,
            questions: pendingQuestions,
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
        if (stage === 'write-functional-spec') {
          const draft = validateDraft(JSON.parse(result.outputs[0].content), order.inputs);
          await DBOS.runStep(async () => {
            const { validateBindings } = await import('../../packages/engines/specification/index.ts');
            await validateBindings(run.id, draft);
          }, { name: 'verify-functional-bindings' });
        }
        if (stage === 'specify-module') {
          if (authoring) {
            const draft = state.outputs.find(output => output.path === module.id + '.functional.json')!;
            const spec = assembleSpecification(validateDraft(JSON.parse(draft.content), order.inputs), JSON.parse(result.outputs[0].content));
            // Preserve the model reply in dialogue. Only the assembled spec goes to downstream workers.
            result.outputs = [{ ...result.outputs[0], content: JSON.stringify(spec) }];
          }
          state.specification = await DBOS.runStep(
            async () => (await acceptSpecification(run, module, order.inputs, JSON.parse(result.outputs[0].content))).record,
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
          /Invalid v1 worker result|Invalid module spec|Field is outside the verified template|Reuse decision lacks|Reuse needs verified|New renderings receive|Duplicate criterion|Specification cites|Accepted result|Output outside assignment|Evidence locator outside|Superseded or mismatched worker result|not valid JSON|Unexpected token|Implementation typecheck failed/.test(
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
  if (state.candidate) await finishCandidate(run, state, module, timeout);
  state.status = 'accepted';
  await save(state);
  await logTransition(state, 'accepted', state.candidate ?? state.specification!.revision);
  return state;
}
export const moduleWorkflow = DBOS.registerWorkflow(processModule, { name: 'lattice-module' });
