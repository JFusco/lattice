import { DBOS } from '@dbos-inc/dbos-sdk';
import { digest, verifyResult } from '../../packages/contracts/agents/index.ts';
import type { Evidence, WorkOrder } from '../../packages/contracts/agents/index.ts';
import { runAgent } from '../../packages/adapters/agents/runner.ts';
import type { RunnerOutcome } from '../../packages/adapters/agents/runner.ts';
import type { Candidate } from '../../packages/adapters/agents/candidate.ts';
import { listArtifacts } from '../../packages/engines/intake/index.ts';
import { writingGuidance } from '../../packages/engines/specification/authorship.ts';
import { syntheticResult } from '../../packages/orchestration/assignment.ts';
import type { Run, State, ModuleInput } from '../../packages/orchestration/run.ts';
import { phaseProfile } from '../../packages/orchestration/run.ts';
import { runCodeAttempt, starterContext } from './build.ts';
import { readStarterAssets } from './starter-assets.ts';

export async function sources(run: Run, module: ModuleInput) {
  const records = (await listArtifacts(run.id)).filter(
    (a) => !module.sourceIds || module.sourceIds.includes(a.id),
  );
  if (module.sourceIds?.some((id) => !records.some((record) => record.id === id)))
    throw new Error('Waiting for a required artifact import');
  if (!records.length || records.some((r) => r.status === 'unavailable' || !r.evidence.length))
    throw new Error('Waiting for readable source evidence; import the missing artifact and retry');
  return records.flatMap((record) =>
    record.evidence.map((e) => ({
      id: record.id,
      revision: record.revision,
      locator: e.locator,
      text: e.text,
    })),
  );
}
export function refs(records: Awaited<ReturnType<typeof sources>>): Evidence[] {
  return records.map(({ id, revision, locator }) => ({ id, revision, locator }));
}
type Outcome = RunnerOutcome & { sealed?: { attempt: Candidate; candidate: string } };
async function invoke(
  run: Run,
  module: ModuleInput,
  order: WorkOrder,
  state: State,
  peer: boolean,
): Promise<Outcome> {
  const profile = phaseProfile(run, module, order.stage, state.taskId);
  if (!profile) throw new Error('No frozen runner profile for ' + order.stage);
  if (run.mode === 'synthetic')
    return {
      result: verifyResult(order, syntheticResult(order, state, peer)),
      observed: { runner: 'synthetic', model: 'unreported', effort: 'unreported' },
    };
  const evidence = await sources(run, module);
  if (digest(order.inputs) !== digest(refs(evidence))) throw new Error('Assignment inputs have changed');
  const writing = run.phases['write-functional-spec'] && !peer
    ? await writingGuidance(order.stage) : undefined;
  if (writing?.skill === 'acceptance-criteria-writer') {
    const draft = state.outputs.find(output => output.path === module.id + '.functional.json');
    if (!draft) throw new Error('Missing frozen functional specification');
    return runAgent(profile, order, {
      writing, priorOutputs: [draft], correctionFromLastAttempt: state.correction,
      dialogue: state.dialogue.filter(message => message.result.stage === order.stage || message.from === 'coordinator'),
      developerDecisions: state.decisions,
    });
  }
  const scopedWriter = !peer && module.implementationTasks &&
    (order.stage === 'implement-module-and-stories' || order.stage === 'write-unit-tests');
  const { specificationContext } = await import('../../packages/engines/specification/index.ts');
  const guidance =
    order.stage === 'interpret-artifacts' || order.stage === 'inspect-cms' || peer || scopedWriter
      ? undefined
      : await specificationContext(run.id);
  // Only evidence assigned to this module is visible to its runner.
  if (guidance)
    guidance.artifacts = guidance.artifacts.filter(
      (a) => !module.sourceIds || module.sourceIds.includes(a.id),
    );
  const starter = starterContext(run, state, order);
  const task = module.implementationTasks?.find((item) => item.id === state.taskId);
  const assets = task?.assetPaths && starter
    ? await readStarterAssets(run.starter!.repo, starter.base, task.assetPaths)
    : undefined;
  const context = {
    writing,
    guidance,
    correctionFromLastAttempt: state.correction,
    targetInspection: state.targetInspection,
    evidence,
    priorOutputs: scopedWriter ? state.outputs.filter((output) => output.path.endsWith('.spec.json')) : state.outputs,
    dialogue: scopedWriter ? state.dialogue.filter(({ from, result }) =>
      from === 'coordinator' || result.status === 'ask-human' || result.status === 'ask-peer') : state.dialogue,
    ...(scopedWriter && {
      taskId: state.taskId,
      moduleObjective: module.objective,
      standards: (await import('../../packages/engines/specification/frontend.ts')).frontendRequirements,
    }),
    developerDecisions: state.decisions,
    starter: starter && { ...starter, assets },
  };
  if (!peer && (order.stage === 'implement-module-and-stories' || order.stage === 'write-unit-tests')) {
    return runCodeAttempt(
      run,
      profile,
      order,
      state.candidate ?? state.priorCandidate ?? run.starter!.base,
      context,
      task?.typecheck,
    );
  }
  return runAgent(profile, order, context);
}
export async function dispatch(run: Run, module: ModuleInput, order: WorkOrder, state: State, peer: boolean) {
  const started = performance.now();
  const profile = phaseProfile(run, module, order.stage, state.taskId);
  const { recordEvent } = await import('../../packages/orchestration/telemetry.ts');
  const event = {
    id: digest([run.id, module.id, order.assignmentId, 'runner']),
    phase: order.stage,
    configured: profile,
    moduleId: module.id,
    attempt: order.assignmentId,
  };
  try {
    const outcome = await invoke(run, module, order, state, peer);
    await recordEvent(run.id, {
      ...event,
      status: outcome.result.status,
      durationMs: Math.round(performance.now() - started),
      runner: outcome.observed.runner,
      model: outcome.observed.model,
      effort: outcome.observed.effort,
      ...('usage' in outcome && { usage: outcome.usage }),
    });
    return outcome;
  } catch (error) {
    await recordEvent(run.id, {
      ...event,
      status: 'failed',
      durationMs: Math.round(performance.now() - started),
      runner: profile?.runner,
    });
    throw error;
  }
}
export const coordinatorWorkflow = DBOS.registerWorkflow(
  async (run: Run, module: ModuleInput, order: WorkOrder, state: State) => {
    return DBOS.runStep(() => dispatch(run, module, order, state, true), {
      name: 'coordinator-evidence-reply',
    });
  },
  { name: 'lattice-coordinator' },
);
