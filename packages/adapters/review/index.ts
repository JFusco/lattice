import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { privateDirectory, privateRoot, runDirectory } from '../../contracts/private.ts';
import { frontendRequirements } from '../../engines/specification/frontend.ts';

const exec = promisify(execFile);
export const reviewRevision = '53ff577a6f6a234869403d852196e55c52d6496b';
export type ClaudeReview = {
  provider: 'claude';
  model: string;
  fingerprint: string;
};

export function completedClaudeReview(state: {
  ledger?: { stage: string; agent?: { provider?: string; observed?: { model?: string } } }[];
}, fingerprint: string): ClaudeReview {
  const reviews = state.ledger?.filter(({ stage }) => stage === 'review' || stage === 'recheck') ?? [];
  const model = 'claude-opus-5-5';
  if (reviews[0]?.stage !== 'review' || !/^[a-f0-9]{64}$/.test(fingerprint) ||
      reviews.some(({ agent }) => agent?.provider !== 'claude' || agent.observed?.model !== model))
    throw new Error('The completed review must record Claude Opus 5.5 for every review and recheck');
  return { provider: 'claude', model, fingerprint };
}

type Request = {
  runId: string;
  project: string;
  base: string;
  files: string[];
  requirements: string;
  checks: string[];
};
export async function reviewCandidate(request: Request) {
  const { project, base, files, checks } = request;
  const helper = process.env.LATTICE_REVIEW_HOME ?? join(privateRoot(), 'tools', 'agent-review-workflows');
  const python = process.env.LATTICE_REVIEW_PYTHON ?? join(helper, '.venv', 'bin', 'python');
  const git = async (cwd: string, ...args: string[]) =>
    (await exec('git', ['-C', cwd, ...args], { maxBuffer: 8 * 1024 * 1024 })).stdout.trim();
  if (
    (await git(helper, 'rev-parse', 'HEAD')) !== reviewRevision ||
    (await git(helper, 'status', '--short', '--untracked-files=no'))
  )
    throw new Error('Install the pinned review helper using scripts/setup-review.sh');
  const invoke = async (...args: string[]) => {
    const env: NodeJS.ProcessEnv = {};
    for (const key of [
      'PATH',
      'HOME',
      'USER',
      'LOGNAME',
      'TMPDIR',
      'LANG',
      'CLAUDE_CONFIG_DIR',
      'CODEX_HOME',
      'ANTHROPIC_API_KEY',
      'OPENAI_API_KEY',
    ])
      if (process.env[key]) env[key] = process.env[key];
    const { stdout } = await exec(python, [join(helper, 'scripts', 'review_cli.py'), ...args], {
      cwd: project,
      env,
      maxBuffer: 16 * 1024 * 1024,
    });
    const output = stdout.trim();
    return JSON.parse(output.slice(output.lastIndexOf('\n{') + 1));
  };
  const key = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  const dir = await privateDirectory(join(runDirectory(request.runId), 'review', key));
  const receipt = join(dir, 'helper-run.json');
  let helperRun: string;
  try {
    helperRun = JSON.parse(await readFile(receipt, 'utf8')).helperRun;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    await writeFile(
      join(dir, 'requirements.md'),
      request.requirements + '\n\n' + Object.values(frontendRequirements).join('\n'),
      { mode: 0o600 },
    );
    await mkdir(join(dir, 'runs'), { recursive: true, mode: 0o700 });
    const started = await invoke(
      'start',
      'implementation',
      '--project',
      project,
      '--base',
      base,
      '--requirements',
      join(dir, 'requirements.md'),
      '--runs-dir',
      join(dir, 'runs'),
      '--reviewer-provider',
      'claude',
      '--reviewer-model',
      'claude-opus-5-5',
      '--reviewer-effort',
      'high',
      '--implementer-model',
      'claude-opus-5-5',
      '--implementer-effort',
      'high',
      '--coordinator-model',
      'gpt-6.2-astra',
      '--coordinator-effort',
      'xhigh',
      ...files.flatMap((f) => ['--scope', f]),
      ...checks.flatMap((c) => ['--check', c]),
    );
    helperRun = started.run;
    if (
      started.agent_providers.reviewer !== 'claude' ||
      started.agent_providers.implementer !== 'claude' ||
      started.agent_profile.coordinator.effort !== 'xhigh'
    )
      throw new Error('Unexpected review profile');
    await writeFile(
      receipt + '.tmp',
      JSON.stringify({ helperRun, profile: started.agent_profile, fallbacks: started.agent_fallbacks }),
      { mode: 0o600 },
    );
    await rename(receipt + '.tmp', receipt);
  }
  let status = await invoke('status', helperRun);
  if (status.status === 'ready') {
    await invoke('run', helperRun);
    status = await invoke('status', helperRun);
  }
  if (status.status !== 'complete')
    throw new Error('Review ' + status.status + '; resume the recorded helper run ' + helperRun);
  const reviewState = JSON.parse(await readFile(join(helperRun, 'state.json'), 'utf8'));
  // Check the recorded provider before committing any repairs from the helper.
  completedClaudeReview(reviewState, reviewState.target_fingerprint);
  await git(project, 'add', '--', ...files);
  if (await git(project, 'diff', '--cached', '--name-only'))
    await git(project, 'commit', '-m', 'fix(module): apply reviewed repairs');
  const head = await git(project, 'rev-parse', 'HEAD');
  const verified = await invoke('verify-target', helperRun, '--head', head, '--pr-base', base);
  if (verified.status !== 'PASS' || verified.head !== head)
    throw new Error('The review helper could not verify the exact Git head');
  const claude = completedClaudeReview(reviewState, verified.saved_fingerprint);
  return { helperRun, head, claude };
}
