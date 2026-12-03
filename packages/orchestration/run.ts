import { mkdir, open, readFile, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { readDocument, storeDocument } from './documents.ts';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runDirectory } from '../contracts/private.ts';
import { compileContract } from '../contracts/validate.ts';
import { checkOwnedPath } from '../adapters/agents/candidate.ts';
import type { Profile, Question, Answer, WorkOrder, WorkerResult } from '../contracts/agents/index.ts';

export type ImplementationTask = {
  id: string;
  objective: string;
  outputs: string[];
  readPaths?: string[];
  assetPaths?: string[];
  profile?: string;
  typecheck?: boolean;
};
export type ModuleInput = {
  id: string;
  objective: string;
  sourceIds?: string[];
  readPaths?: string[];
  implementation?: string[];
  implementationTasks?: ImplementationTask[];
  specificationSource?: { runId: string; moduleId: string; revision: string };
  storybookCatalog?: string;
  browserTests?: string[];
  tests?: string[];
};
export type BuildInput = {
  target: string;
  modules: ModuleInput[];
  starter?: { repo: string; base: string };
  checks?: string[];
  registration?: {
    moduleId: string;
    manifestDigest: string;
    planDigest: string;
    provisionerRevision: string;
    principal: string;
  };
};
export type Run = BuildInput & {
  id: string;
  mode: 'synthetic' | 'agents';
  version: string;
  profiles: Record<string, Profile>;
  phases: Record<string, string>;
  fallback: 'none';
};
export type Decision = {
  receipt: string;
  origin?: 'developer' | 'synthetic-fixture';
  questionDigest: string;
  assignmentId: string;
  inputDigest: string;
  questions?: Question[];
  answers: Answer[];
};
export type State = {
  runId: string;
  moduleId: string;
  phase: string;
  taskId?: string;
  status: 'working' | 'pending' | 'blocked' | 'accepted';
  order?: WorkOrder;
  pending?: { digest: string; questions: Question[]; answerCommand: string };
  decisions: Decision[];
  dialogue: { from: string; to: string; result: WorkerResult }[];
  outputs: (WorkerResult['outputs'][number] & { reportedRevision?: string })[];
  evidence: WorkerResult['evidence'];
  executions?: {
    assignmentId: string;
    stage: string;
    taskId?: string;
    configured: Profile;
    observed: { runner: string; model: string; effort: string };
    usage?: { inputTokens?: number; outputTokens?: number };
  }[];
  observed?: { runner: string; model: string; effort: string };
  targetInspection?: import('../adapters/cms/provider.ts').Inspection;
  correction?: string;
  reason?: string;
  timeouts: number;
  generation?: number;
  candidate?: string;
  priorCandidate?: string;
  deliveryHead?: string;
  specification?: { revision: string; moduleId: string; criteria: string[] };
};
const id = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' };
const text = { type: 'string', minLength: 1, maxLength: 4000 };
const strings = { type: 'array', items: text, minItems: 1, uniqueItems: true };
const validInput = compileContract({
  type: 'object',
  additionalProperties: false,
  required: ['target', 'modules'],
  properties: {
    target: id,
    modules: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'objective'],
        properties: {
          id,
          objective: text,
          sourceIds: { ...strings, items: id },
          readPaths: strings,
          implementation: strings,
          implementationTasks: {
            type: 'array', minItems: 1, maxItems: 100,
            items: {
              type: 'object', additionalProperties: false,
              required: ['id', 'objective', 'outputs'],
              properties: { id, objective: text, outputs: strings, readPaths: strings, assetPaths: strings, profile: id,
                typecheck: { type: 'boolean' } },
            },
          },
          specificationSource: {
            type: 'object', additionalProperties: false,
            required: ['runId', 'moduleId', 'revision'],
            properties: { runId: id, moduleId: id, revision: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
          },
          tests: strings,
          storybookCatalog: text,
          browserTests: strings,
        },
      },
    },
    starter: {
      type: 'object',
      additionalProperties: false,
      required: ['repo', 'base'],
      properties: { repo: text, base: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' } },
    },
    checks: { type: 'array', items: text },
    registration: {
      type: 'object',
      additionalProperties: false,
      required: ['moduleId', 'manifestDigest', 'planDigest', 'provisionerRevision', 'principal'],
      properties: {
        moduleId: id,
        manifestDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        planDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        provisionerRevision: { type: 'string', pattern: '^[a-f0-9]{40}$' },
        principal: text,
      },
    },
  },
});

let localVersion: string | undefined;
export function appVersion() {
  if (process.env.LATTICE_WORKFLOW_VERSION) return process.env.LATTICE_WORKFLOW_VERSION;
  if (localVersion) return localVersion;
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const hash = createHash('sha256');
  function add(path: string) {
    hash
      .update(path)
      .update('\0')
      .update(readFileSync(join(root, path)))
      .update('\0');
  }
  function visit(dir: string) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const path = join(dir, entry.name);
      if (
        entry.isDirectory() &&
        !['node_modules', 'dist', 'coverage', '.next', 'storybook-static'].includes(entry.name)
      )
        visit(path);
      else if (entry.isFile() && /\.(ts|tsx|json|sql)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
        add(path);
    }
  }
  visit('apps/worker');
  visit('packages');
  add('skills/ba-spec-writer/SKILL.md');
  add('skills/acceptance-criteria-writer/SKILL.md');
  add('pnpm-lock.yaml');
  add('config/agent-phases.json');
  localVersion = 'lattice-v1-' + hash.digest('hex').slice(0, 16);
  return localVersion;
}
export const moduleWorkflowId = (runId: string, moduleId: string) => 'lattice.' + runId + '.' + moduleId;

export function phaseProfile(run: Run, module: ModuleInput, stage: string, taskId?: string) {
  const task = stage === 'implement-module-and-stories'
    ? module.implementationTasks?.find((item) => item.id === taskId)
    : undefined;
  return run.profiles[task?.profile ?? run.phases[stage]];
}

export async function writeImmutable(path: string, value: unknown) {
  const temp = path + '.' + randomUUID() + '.tmp';
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(JSON.stringify(value, null, 2));
      await file.sync();
    } finally {
      await file.close();
    }
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
}
export function requirePreviewInputs(module: ModuleInput) {
  if (!module.storybookCatalog) throw new Error('Agent previews require an enrolled Storybook catalog');
  if (!module.browserTests?.length) throw new Error('Agent previews require enrolled browser test files');
  for (const path of module.browserTests) {
    checkOwnedPath(path);
    if (!/\.browser\.[cm]?js$/.test(path) || !module.implementation?.includes(path))
      throw new Error('Browser tests must be owned .browser.js, .browser.mjs or .browser.cjs implementation files');
  }
}

export async function createRun(idValue: string, mode: Run['mode'], input: unknown): Promise<Run> {
  if (!/^[a-zA-Z0-9][A-Za-z0-9_-]{0,79}$/.test(idValue)) throw new Error('Invalid run ID');
  if (!validInput(input)) throw new Error('Invalid run input: ' + JSON.stringify(validInput.errors));
  const config = input as BuildInput;
  if (config.registration && !config.modules.some((m) => m.id === config.registration!.moduleId))
    throw new Error('Registration must name a module in this run');
  if (new Set(config.modules.map((m) => m.id)).size !== config.modules.length)
    throw new Error('Duplicate module ID');
  if (config.modules.filter((m) => m.implementation).length > 1)
    throw new Error('Review and build one implemented module per site run');
  for (const m of config.modules) {
    if ((m.implementation || m.tests) && !config.starter)
      throw new Error('Code assignments require a private starter and base');
    if (m.implementation && !m.tests) throw new Error('List owned post-implementation Vitest outputs');
    if (mode === 'agents' && m.implementation) requirePreviewInputs(m);
    if (m.tests && !m.implementation) throw new Error('Unit-test assignments require implementation outputs');
    [...(m.readPaths ?? []), ...(m.implementation ?? []), ...(m.tests ?? [])].forEach(checkOwnedPath);
    if (m.storybookCatalog) {
      if (!m.implementation) throw new Error('A Storybook catalog requires a code build');
      checkOwnedPath(m.storybookCatalog);
    }
    if (m.implementationTasks) {
      const tasks = m.implementationTasks;
      const owned = tasks.flatMap((task) => task.outputs);
      if (new Set(tasks.map((task) => task.id)).size !== tasks.length)
        throw new Error('Duplicate implementation task ID');
      if (!m.implementation || owned.length !== m.implementation.length ||
          new Set(owned).size !== owned.length || owned.some((path) => !m.implementation!.includes(path)))
        throw new Error('Implementation tasks must partition the module’s owned outputs');
      for (const task of tasks) {
        task.readPaths?.forEach(checkOwnedPath);
        for (const path of task.assetPaths ?? []) {
          checkOwnedPath(path);
          if (!path.startsWith('public/') || !/\.(avif|gif|jpe?g|png|svg|webp)$/i.test(path))
            throw new Error('Implementation asset evidence must name a public image');
        }
      }
      if (m.tests?.some((path) => owned.includes(path)))
        throw new Error('Implementation tasks and Vitest must own different files');
    }
    if (m.specificationSource?.runId === idValue)
      throw new Error('A specification source must be an earlier run');
  }
  const routing = JSON.parse(
    await readFile(new URL('../../config/agent-phases.json', import.meta.url), 'utf8'),
  );
  for (const task of config.modules.flatMap((module) => module.implementationTasks ?? [])) {
    if (task.profile && !Object.hasOwn(routing.profiles, task.profile))
      throw new Error('Unknown implementation profile for task ' + task.id);
  }
  const run: Run = {
    ...config,
    id: idValue,
    mode,
    version: appVersion(),
    profiles: routing.profiles,
    phases: routing.phases,
    fallback: 'none',
  };
  const path = runDirectory(idValue);
  await mkdir(path, { recursive: true, mode: 0o700 });
  await storeDocument(run.id, 'run', 'enrollment', run, true);
  await writeImmutable(join(path, 'run.json'), run);
  return run;
}
export async function loadRun(runId: string): Promise<Run> {
  const directory = runDirectory(runId);
  const saved = await readDocument<Run>(runId, 'run', 'enrollment');
  if (saved) return saved;
  const file = JSON.parse(await readFile(join(directory, 'run.json'), 'utf8'));
  await storeDocument(runId, 'run', 'enrollment', file);
  return file;
}
export function syntheticInput(): BuildInput {
  return {
    target: 'synthetic',
    modules: [
      {
        id: 'feature',
        objective: 'Specify an editable heading and ask the developer for the unresolved heading choice.',
      },
      { id: 'summary', objective: 'Specify the second independent module.' },
    ],
  };
}
