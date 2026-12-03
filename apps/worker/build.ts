import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runAgent } from '../../packages/adapters/agents/runner.ts';
import type { Profile } from '../../packages/contracts/agents/index.ts';
import { digest } from '../../packages/contracts/agents/index.ts';
import type { WorkOrder, WorkerResult } from '../../packages/contracts/agents/index.ts';
import { runDirectory } from '../../packages/contracts/private.ts';
import {
  openAttempt,
  sealAttempt,
  closeAttempt,
  acceptReviewedHead,
} from '../../packages/adapters/agents/candidate.ts';
import { readDocument, storeDocument } from '../../packages/orchestration/documents.ts';
import { writeImmutable } from '../../packages/orchestration/run.ts';
import type { Run, State } from '../../packages/orchestration/run.ts';

function git(repo: string, args: string[]) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
}
export function starterContext(run: Run, state: State, order: WorkOrder) {
  if (!run.starter) return undefined;
  const base = state.candidate ?? state.priorCandidate ?? run.starter.base;
  const paths = git(run.starter.repo, ['ls-tree', '-r', '--name-only', base]).trim().split('\n');
  const module = run.modules.find((m) => m.id === order.moduleId)!;
  const task = module.implementationTasks?.find((item) => item.id === state.taskId);
  const reads = new Set([
    ...(task ? task.readPaths ?? [] : module.readPaths ?? []),
    ...(!task ? module.implementation ?? [] : []),
    ...order.ownedOutputs,
    'package.json',
    'tsconfig.json',
    '.storybook/main.ts',
    'next.config.ts',
    'next.config.mjs',
  ]);
  const selected = paths.filter((path) => reads.has(path));
  return {
    base,
    paths,
    files: Object.fromEntries(
      selected.map((path) => [path, git(run.starter!.repo, ['show', base + ':' + path])]),
    ),
  };
}
async function writeOwnedFile(directory: string, path: string, content: string) {
  const pieces = path.split('/');
  let current = directory;
  for (const [index, piece] of pieces.entries()) {
    current = join(current, piece);
    try {
      const entry = await lstat(current);
      if (entry.isSymbolicLink() || (index < pieces.length - 1 ? !entry.isDirectory() : !entry.isFile()))
        throw new Error('Owned path crosses an unsupported file type');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  await mkdir(dirname(current), { recursive: true });
  await writeFile(current, content);
}

export async function runCodeAttempt(
  run: Run,
  profile: Profile,
  order: WorkOrder,
  base: string,
  context: unknown,
  typecheck = false,
) {
  const attempt = openAttempt(run.starter!.repo, base, join(runDirectory(run.id), 'attempts'), order);
  try {
    const outcome = await runAgent(profile, order, context, attempt.directory);
    if (outcome.result.status !== 'accepted') return outcome;
    for (const output of outcome.result.outputs)
      await writeOwnedFile(attempt.directory, output.path, output.content);
    if (typecheck) {
      const { checkTaskTypes } = await import('./task-typecheck.ts');
      await checkTaskTypes(attempt.directory);
    }
    const candidate = sealAttempt(attempt, order);
    return { ...outcome, sealed: { attempt, candidate } };
  } finally {
    closeAttempt(attempt);
  }
}
export type ReviewedBuild = {
  runId: string;
  target: string;
  buildId: string;
  commit: string;
  storybookDir: string;
  applicationDir: string;
  helperRun: string;
  candidate: string;
};
export async function reviewedBuild(run: Run): Promise<ReviewedBuild | null> {
  try {
    const module = run.modules.find((m) => m.implementation);
    const { activeRevision } = await import('../../packages/orchestration/revisions.ts');
    const rev = module && (await activeRevision(run.id, module.id));
    const file = rev ? 'reviewed-build-' + rev.generation + '.json' : 'reviewed-build.json';
    if (process.env.DBOS_SYSTEM_DATABASE_URL)
      return readDocument<ReviewedBuild>(run.id, 'reviewed-build', file);
    return JSON.parse(await readFile(join(runDirectory(run.id), file), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
async function pnpm(directory: string, args: string[], expectedHead: string) {
  const environment = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    CI: 'true',
  };
  try {
    await promisify(execFile)('pnpm', args, {
      cwd: directory,
      timeout: 600_000,
      maxBuffer: 8 * 1024 * 1024,
      env: environment,
    });
  } catch {
    throw new Error('Reviewed starter check failed: pnpm ' + args.slice(0, 4).join(' '));
  }
  if (
    git(directory, ['rev-parse', 'HEAD']).trim() !== expectedHead ||
    git(directory, ['status', '--porcelain', '--untracked-files=no']).trim()
  )
    throw new Error('Build or checks changed reviewed sources');
}

async function existingCandidateBuild(run: Run, state: State) {
  const existing = await reviewedBuild(run);
  if (existing && existing.candidate !== state.candidate)
    throw new Error('A different candidate supplied the enrolled build');
  return existing;
}

type CandidateReview = { helperRun: string; head: string };

export async function reviewStarter(
  run: Run,
  state: State,
  module: Run['modules'][number],
): Promise<CandidateReview> {
  const existing = await existingCandidateBuild(run, state);
  if (existing) return { helperRun: existing.helperRun, head: existing.commit };
  const starter = run.starter!;
  const directory = join(runDirectory(run.id), 'review-' + state.candidate!);
  try {
    await lstat(join(directory, '.git'));
    git(directory, ['merge-base', '--is-ancestor', state.candidate!, 'HEAD']);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    git(starter.repo, ['worktree', 'add', '--detach', directory, state.candidate!]);
  }
  const reviewBase = git(directory, ['rev-parse', 'HEAD']).trim();
  await pnpm(directory, ['install', '--frozen-lockfile'], reviewBase);
  const { reviewCandidate } = await import('../../packages/adapters/review/index.ts');
  return reviewCandidate({
    project: directory,
    base: starter.base,
    files: [...module.implementation!, ...(module.tests ?? [])],
    requirements: JSON.stringify({
      objective: module.objective,
      output: state.outputs.filter((o) => o.path.endsWith('.spec.json')),
    }),
    checks: run.checks ?? [],
    runId: run.id,
  });
}

export async function buildReviewedStarter(
  run: Run,
  state: State,
  module: Run['modules'][number],
  review: CandidateReview,
) {
  const existing = await existingCandidateBuild(run, state);
  if (existing) {
    if (existing.commit !== review.head || existing.helperRun !== review.helperRun)
      throw new Error('Existing build differs from the completed independent review');
    return existing;
  }
  const starter = run.starter!;
  const directory = join(runDirectory(run.id), 'review-' + state.candidate!);
  if (
    git(directory, ['rev-parse', 'HEAD']).trim() !== review.head ||
    git(directory, ['status', '--porcelain', '--untracked-files=no']).trim()
  )
    throw new Error('Reviewed checkout does not match verified delivery head');
  let unitCheck;
  if (module.tests?.length) {
    const resultsDirectory = await mkdtemp(join(tmpdir(), 'lattice-vitest-'));
    try {
      const json = join(resultsDirectory, 'results.json');
      await pnpm(
        directory,
        ['exec', 'vitest', 'run', '--reporter=json', '--outputFile=' + json, ...module.tests],
        review.head,
      );
      const report = JSON.parse(await readFile(json, 'utf8'));
      if (!report.numPassedTests)
        throw new Error('No passing test cases were executed on the reviewed candidate');
      const { ingestVitest } = await import('../../packages/engines/verification/test-evidence.ts');
      const results = await ingestVitest(
        run.id,
        module.id,
        state.specification!.revision,
        review.head,
        report,
      );
      unitCheck = {
        head: review.head,
        command: ['pnpm', 'exec', 'vitest', 'run', ...module.tests],
        results,
        passed: report.numPassedTests,
      };
    } finally {
      await rm(resultsDirectory, { recursive: true, force: true });
    }
  }
  await pnpm(directory, ['run', 'build'], review.head);
  const buildStorybook = () => pnpm(directory, ['run', 'build-storybook'], review.head);
  const storyPath = module.implementation?.find((path) => /\.stories\.[cm]?[jt]sx?$/.test(path));
  let catalogBuild;
  if (storyPath || module.storybookCatalog) {
    const { readSpecification } = await import('../../packages/engines/specification/store.ts');
    const { buildStorybookWithSpecification } = await import('../../packages/adapters/storybook/specification.ts');
    const { revision, body } = await readSpecification(run.id, module.id, state.specification!.revision);
    if (module.storybookCatalog) {
      const { buildStorybookCatalog } = await import('../../packages/adapters/storybook/catalog.ts');
      catalogBuild = await buildStorybookCatalog(directory, {
        catalog: JSON.parse(git(directory, ['show', review.head + ':' + module.storybookCatalog])),
        reviewedPaths: new Set(git(directory, ['ls-tree', '-rz', '--name-only', review.head]).split('\0')),
        spec: body, revision, specId: 'lattice-specification-' + module.id.toLowerCase().replaceAll('_', '-'),
      }, (config) => pnpm(directory, ['run', 'build-storybook', '--config-dir', config], review.head));
    } else await buildStorybookWithSpecification(
      directory,
      { moduleId: module.id, revision, spec: body, storyPath: storyPath! },
      buildStorybook,
    );
  } else {
    await buildStorybook();
  }
  const storybookDir = catalogBuild?.storybookDir ?? await realpath(join(directory, 'storybook-static'));
  const applicationDir = await realpath(join(directory, '.next'));
  const buildId = digest([
    review.head,
    await readFile(join(directory, 'pnpm-lock.yaml'), 'utf8'),
    await readFile(join(applicationDir, 'BUILD_ID'), 'utf8'),
    catalogBuild?.indexSource ?? await readFile(join(storybookDir, 'index.json'), 'utf8'),
  ]);
  acceptReviewedHead(starter.repo, run.id, state.candidate!, review.head, [
    ...module.implementation!,
    ...(module.tests ?? []),
  ]);
  const record = {
    runId: run.id,
    target: run.target,
    buildId,
    commit: review.head,
    storybookDir,
    applicationDir,
    helperRun: review.helperRun,
    candidate: state.candidate!,
    unitCheck,
    ...(catalogBuild?.designChecks && { designChecks: catalogBuild.designChecks }),
  };
  const file = state.generation ? 'reviewed-build-' + state.generation + '.json' : 'reviewed-build.json';
  await storeDocument(run.id, 'reviewed-build', file, record);
  await writeImmutable(join(runDirectory(run.id), file), record);
  return record;
}
