import { digest, assertOrder } from '../contracts/agents/index.ts';
import type { Evidence, WorkerResult, WorkOrder } from '../contracts/agents/index.ts';
import type { ImplementationTask, Run, ModuleInput, State } from './run.ts';

export function assignment(
  run: Run,
  module: ModuleInput,
  stage: string,
  inputs: Evidence[],
  state: State,
  attempt: number,
  task?: ImplementationTask,
): WorkOrder {
  const stages: Record<string, { paths: string[]; instructions: string }> = {
    'interpret-artifacts': {
      paths: [module.id + '.evidence.json'],
      instructions:
        'Extract the requested behaviors and unresolved product choices from the supplied sources. Preserve the exact artifact ID, revision and locator for each fact. Record missing decisions without guessing.',
    },
    'inspect-cms': {
      paths: [module.id + '.cms.json'],
      instructions:
        'Summarize the private worker’s read-only target inspection and verified inventory. Identify known native bindings and any unavailable operations. Leave missing field and rendering IDs unresolved.',
    },
    'specify-module': {
      paths: [module.id + '.spec.json'],
      instructions:
        'Serialize one ModuleSpec matching the supplied moduleSchema. Include named source revisions, locators, and observable checks.',
    },
    'write-unit-tests': {
      paths: module.tests ?? [],
      instructions:
        'Use Vitest to exercise the accepted unit-test criteria against the implemented production module. Include each criterion ID in the test title. Return complete test files; the driver records executed results.',
    },
    'implement-module-and-stories': {
      paths: module.implementation ?? [],
      instructions:
        'Supply production code and story source. Reuse the project module and its real CSS in stories, preserving editable field bindings. The driver writes your source to exact owned paths in this private candidate.',
    },
  };
  const rule = stages[stage];
  if (!rule) throw new Error('Unknown assignment stage ' + stage);
  const ownedOutputs = task?.outputs ?? rule.paths;
  const expectedResult = [
    rule.instructions,
    ...(stage === 'implement-module-and-stories' && module.storybookCatalog && ownedOutputs.includes(module.storybookCatalog)
      ? ['Include nonempty designChecks with a story ID, actual viewport, source {id, revision, locator} from the assigned Figma evidence, selector, and expected computed CSS. Cover the design states and responsive behavior affected by the work.']
      : []),
    ...(stage === 'implement-module-and-stories' && module.browserTests?.some((path) => ownedOutputs.includes(path))
      ? ['Write node:test and Playwright acceptance tests using LATTICE_STORYBOOK_URL and LATTICE_APP_URL. Name the accepted browser criterion ID in each matching test and assert it against the built stories and application.']
      : []),
  ].join(' ');
  const inputDigest = digest({
    module,
    stage,
    inputs,
    decisions: state.decisions,
    outputs: state.outputs,
    prior: state.candidate,
    starter: run.starter?.base,
    targetInspection: state.targetInspection && digest(state.targetInspection),
    ownedOutputs,
    ...(task && { task: task.id }),
  });
  const order: WorkOrder = {
    version: 1,
    runId: run.id,
    moduleId: module.id,
    stage,
    assignmentId: 'attempt-' + digest([run.id, module.id, stage, attempt, inputDigest]).slice(0, 24),
    inputDigest,
    objective: task?.objective ?? module.objective,
    inputs,
    permittedTools: ['provided-evidence'],
    ownedOutputs,
    expectedResult,
  };
  assertOrder(order);
  return order;
}
export function syntheticResult(order: WorkOrder, state: State, peer = false): WorkerResult {
  const { runId, moduleId, assignmentId, inputDigest, stage } = order;
  const base = {
    version: 1 as const,
    runId,
    moduleId,
    assignmentId,
    inputDigest,
    stage,
    deduplicationKey: digest([order, state.dialogue.length, state.decisions.length, peer]),
    outputs: [],
    evidence: order.inputs,
    questions: [],
    detail: '',
  };
  if (peer)
    return {
      ...base,
      status: 'accepted',
      outputs: [
        { path: order.ownedOutputs[0], revision: 'fixture-v1', content: JSON.stringify(order.inputs) },
      ],
      detail: 'Coordinator located the heading requirement.',
    };
  if (stage === 'interpret-artifacts' || stage === 'inspect-cms') {
    const content =
      stage === 'inspect-cms' ? JSON.stringify(state.targetInspection) : JSON.stringify(order.inputs);
    return {
      ...base,
      status: 'accepted',
      outputs: [{ path: order.ownedOutputs[0], revision: digest(content), content }],
    };
  }
  if (moduleId === 'feature' && !state.dialogue.some((message) => message.from === 'coordinator'))
    return {
      ...base,
      status: 'ask-peer',
      questions: [{ id: 'source', prompt: 'Which source identifies the heading?', options: [] }],
    };
  if (moduleId === 'feature' && !state.decisions.length)
    return {
      ...base,
      status: 'ask-human',
      questions: [
        {
          id: 'heading',
          prompt: 'What heading should appear in the preview?',
          options: [{ id: 'welcome', label: 'Welcome' }],
        },
      ],
    };
  const heading =
    state.decisions[0]?.answers[0]?.response ?? state.decisions[0]?.answers[0]?.optionId ?? moduleId;
  const content = JSON.stringify({
    name: moduleId,
    requirements: [
      {
        id: 'heading',
        behavior: 'Render ' + heading,
        evidence: order.inputs.map((e) => ({ artifactId: e.id, revision: e.revision, locator: e.locator })),
      },
    ],
    fields: [{ name: 'Heading', templateId: null, fieldId: null }],
    mapping: {
      decision: 'new',
      component: moduleId,
      renderingId: null,
      reason: 'No verified rendering has been provided.',
    },
    checks: ['The module visibly displays ' + heading],
  });
  return {
    ...base,
    status: 'accepted',
    outputs: [{ path: order.ownedOutputs[0], revision: digest(content), content }],
  };
}
