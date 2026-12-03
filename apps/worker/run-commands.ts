import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createRun, loadRun, syntheticInput } from '../../packages/orchestration/run.ts';
import type { Run, State } from '../../packages/orchestration/run.ts';
import { checkAnswers, digest, answerOrigin } from '../../packages/contracts/agents/index.ts';
import { importArtifact } from '../../packages/engines/intake/index.ts';
import {
  activeRevision,
  generationWorkflowId,
  recordRevision,
} from '../../packages/orchestration/revisions.ts';
import type { DecisionResponse } from './questions.ts';
import { withClient, worker, launch, status, operation } from './runtime.ts';
export { requestAssetOperation, requestTargetTest, requestRegistrationCheck } from './runtime.ts';
function print(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}
async function relay(run: Run, args: string[], type: 'answer' | 'retry' | 'revise') {
  const { values } = parseArgs({
    args,
    options: {
      module: { type: 'string' },
      assignment: { type: 'string' },
      stage: { type: 'string' },
      'question-digest': { type: 'string' },
      stdin: { type: 'boolean' },
    },
  });
  if (!values.module || !run.modules.some((m) => m.id === values.module))
    throw new Error('Select --module from the run');
  const previous = await activeRevision(run.id, values.module);
  const workflow = generationWorkflowId(run.id, values.module, previous);
  let payload: unknown;
  if (type === 'answer' || type === 'revise') {
    if (!values.stdin || !values.assignment || !values.stage || !values['question-digest'])
      throw new Error('Use the complete pending answer command from run resume');
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  return withClient(async (client) => {
    if (type === 'revise') {
      const commandId = digest([
        run.id,
        values.module,
        values.assignment,
        values.stage,
        values['question-digest'],
        payload,
      ]);
      if (previous?.commandId === commandId) {
        await launch(run);
        return { receipt: commandId, generation: previous.generation };
      }
      const state = await client.getEvent<State>(workflow, 'state', 1);
      if (!state || state.status !== 'accepted')
        throw new Error('Resolve or retry the active assignment before revising an accepted decision');
      const source = state.dialogue.find(
        (message) =>
          message.result.assignmentId === values.assignment &&
          message.result.stage === values.stage &&
          message.result.status === 'ask-human',
      )?.result;
      const decision = state.decisions.find(
        (d) => d.assignmentId === values.assignment && d.questionDigest === values['question-digest'],
      );
      if (!decision) throw new Error('Unknown decision in this module revision');
      const questions = decision.questions ?? source?.questions;
      if (!questions?.length) throw new Error('Original question set is unavailable');
      const answers = checkAnswers(payload, questions);
      if (digest(answers) === digest(decision.answers))
        return { receipt: decision.receipt, generation: previous?.generation ?? 0 };
      const origin = answerOrigin(payload);
      if (
        origin === 'synthetic-fixture' &&
        state.targetInspection?.provider !== 'synthetic' &&
        run.mode !== 'synthetic'
      )
        throw new Error('Synthetic decisions require a synthetic target');
      const decisions = state.decisions.map((d) =>
        d === decision ? { ...d, answers, origin, questions, receipt: commandId } : d,
      );
      const revision = {
        generation: (previous?.generation ?? 0) + 1,
        commandId,
        decisions,
        base: state.deliveryHead ?? state.candidate,
        questionDigest: decision.questionDigest,
      };
      await recordRevision(run.id, values.module!, revision);
      await launch(run);
      return { receipt: commandId, generation: revision.generation, module: values.module };
    }
    const state = await client.getEvent<State>(workflow, 'state', 1);
    if (!state?.order) throw new Error('The worker has no active assignment');
    const assignmentId = values.assignment ?? state.order.assignmentId;
    const stage = values.stage ?? state.phase;
    const questionDigest = values['question-digest'];
    const id = digest([
      type,
      run.id,
      values.module,
      stage,
      assignmentId,
      questionDigest ?? null,
      payload ?? null,
    ]);
    const prior = await client.getEvent<DecisionResponse>(workflow, 'receipt-' + id, 0);
    if (prior) return prior;
    if (stage !== state.phase || assignmentId !== state.order.assignmentId)
      throw new Error('Superseded assignment');
    if (type === 'answer') {
      if (!state.pending || questionDigest !== state.pending.digest)
        throw new Error('No matching pending question');
      checkAnswers(payload, state.pending.questions);
    } else if (state.status !== 'blocked') throw new Error('Only a blocked assignment can be retried');
    const command = {
      id,
      type,
      stage,
      assignmentId,
      inputDigest: state.order.inputDigest,
      questionDigest,
      payload,
    };
    await client.send(workflow, command, 'commands', id);
    const ack = await client.getEvent<DecisionResponse>(workflow, 'receipt-' + id, 10);
    if (!ack) return { status: 'queued', requestId: id };
    if (!ack.accepted) throw new Error(ack.reason);
    return ack;
  });
}
export async function runCommands(args: string[]) {
  const [action, ...rest] = args;
  if (!action || action === '--help') {
    console.log(
      'lattice run worker\nlattice run create [--id ID] (--synthetic | --input FILE)\nlattice run start [ID | --synthetic | --input FILE]\nlattice run status|resume ID\nlattice run scope ID\nlattice run approve ID --scope-digest DIGEST\nlattice run answer|revise ID --module MODULE --assignment ATTEMPT --stage STAGE --question-digest DIGEST --stdin\nlattice run retry ID --module MODULE\nlattice run register ID\nlattice run arrange ID\nlattice run deliver ID [--heading TEXT]\nlattice run operation OPERATION_ID',
    );
    return;
  }
  if (action === 'worker') {
    await worker();
    return;
  }
  if (action === 'operation') {
    const id = rest[0];
    if (!/^operation-[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid worker operation ID');
    print(
      await withClient(async (client) => {
        const h = client.retrieveWorkflow(id);
        const s = await h.getStatus();
        return s?.status === 'SUCCESS' || s?.status === 'ERROR'
          ? h.getResult()
          : { status: s?.status ?? 'unknown' };
      }),
    );
    return;
  }
  if (action === 'create' || (action === 'start' && rest[0]?.startsWith('--'))) {
    const { values } = parseArgs({
      args: rest,
      options: { id: { type: 'string' }, synthetic: { type: 'boolean' }, input: { type: 'string' } },
    });
    if (Boolean(values.synthetic) === Boolean(values.input))
      throw new Error('Choose --synthetic or --input FILE');
    const input = values.synthetic ? syntheticInput() : JSON.parse(await readFile(values.input!, 'utf8'));
    if (values.input && typeof input?.starter?.repo === 'string')
      input.starter.repo = resolve(dirname(values.input), input.starter.repo);
    const run = await createRun(values.id ?? randomUUID(), values.synthetic ? 'synthetic' : 'agents', input);
    if (values.synthetic) {
      const { syntheticTarget, enrollTarget, readTarget } =
        await import('../../packages/adapters/cms/targets.ts');
      let connection;
      try {
        connection = readTarget(run.target);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith('Unknown connection')) throw error;
      }
      if (!connection) enrollTarget(syntheticTarget(run.target));
      else if (connection.provider !== 'synthetic')
        throw new Error('Synthetic example needs its own synthetic target');
      await importArtifact(run.id, 'The module has an editable heading. The product heading is undecided.', {
        id: 'brief',
        label: 'Synthetic brief',
        text: true,
      });
    }
    print(
      action === 'start'
        ? await launch(run)
        : { runId: run.id, version: run.version, target: run.target, status: 'awaiting launch' },
    );
    return;
  }
  if (!rest[0]) throw new Error('Specify a run ID');
  const run = await loadRun(rest[0]);
  if (action === 'scope') {
    const info = await (await import('./approval.ts')).scopePreview(run);
    print({ ...info, approveCommand: 'lattice run approve ' + run.id + ' --scope-digest ' + info.digest });
  } else if (action === 'approve') {
    const { values } = parseArgs({ args: rest.slice(1), options: { 'scope-digest': { type: 'string' } } });
    if (!values['scope-digest']) throw new Error('Specify the reviewed scope digest');
    print(await (await import('./approval.ts')).approvedScope(run, values['scope-digest']));
  } else if (action === 'start') print(await launch(run));
  else if (action === 'status' || action === 'resume') print(await status(run));
  else if (action === 'answer' || action === 'retry' || action === 'revise')
    print(await relay(run, rest.slice(1), action));
  else if (action === 'register') print(await operation('register', run.id, run.version));
  else if (action === 'arrange' || action === 'deliver') {
    if (action === 'arrange' && run.mode === 'agents' && !(await (await import('./build.ts')).reviewedBuild(run)))
      throw new Error('The Storybook preview requires a completed Claude review and passing Figma and browser checks');
    const { values } = parseArgs({ args: rest.slice(1), options: { heading: { type: 'string' } } });
    print(await operation(action, run.id, run.version, values.heading));
  } else throw new Error('Unknown run command: ' + action);
}
