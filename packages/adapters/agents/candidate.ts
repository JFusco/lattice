import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { tmpdir } from 'node:os';
import { digest } from '../../contracts/agents/index.ts';
import type { WorkOrder } from '../../contracts/agents/index.ts';

function git(repo: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string | Buffer) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    input,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}
function revision(repo: string, input: string) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(input)) throw new Error('Expected full Git commit ID');
  return git(repo, ['rev-parse', '--verify', input + '^{commit}']).trim();
}
export function checkOwnedPath(path: string) {
  if (
    !path ||
    path.includes('\\') ||
    posix.isAbsolute(path) ||
    path !== posix.normalize(path) ||
    path.split('/').some((part) => !part || part === '..' || part === '.' || part.toLowerCase() === '.git') ||
    /[\x00-\x1f:*?\[\]]/.test(path)
  )
    throw new Error('Expected an exact repository-relative output file');
}
export type Candidate = {
  repo: string;
  base: string;
  directory: string;
  assignmentId: string;
  inputDigest: string;
};
export function openAttempt(
  repo: string,
  base: string,
  privateDirectory: string,
  order: WorkOrder,
): Candidate {
  order.ownedOutputs.forEach(checkOwnedPath);
  const initial = revision(repo, base);
  mkdirSync(privateDirectory, { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(privateDirectory, 'attempt-'));
  try {
    git(repo, ['worktree', 'add', '--detach', directory, initial]);
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  return { repo, base: initial, directory, assignmentId: order.assignmentId, inputDigest: order.inputDigest };
}
function changedPaths(repo: string, base: string, candidate: string) {
  return git(repo, ['diff', '--name-only', '--no-renames', '-z', base, candidate])
    .split('\0')
    .filter(Boolean);
}
function checkPaths(paths: string[], order: WorkOrder) {
  if (!paths.length || paths.some((file) => !order.ownedOutputs.includes(file)))
    throw new Error('Candidate changes an unowned file or contains no change');
}
const identity = {
  GIT_AUTHOR_NAME: 'Lattice',
  GIT_AUTHOR_EMAIL: 'lattice@localhost',
  GIT_COMMITTER_NAME: 'Lattice',
  GIT_COMMITTER_EMAIL: 'lattice@localhost',
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
};
export function sealAttempt(attempt: Candidate, order: WorkOrder) {
  if (attempt.assignmentId !== order.assignmentId || attempt.inputDigest !== order.inputDigest)
    throw new Error('Superseded candidate assignment');
  git(attempt.directory, ['add', '--all']);
  const tree = git(attempt.directory, ['write-tree']).trim();
  const sha = git(
    attempt.directory,
    ['commit-tree', tree, '-p', attempt.base],
    identity,
    'Lattice candidate\n',
  ).trim();
  checkPaths(changedPaths(attempt.repo, attempt.base, sha), order);
  const ref = 'refs/lattice/candidates/' + digest([order.runId, order.moduleId, order.assignmentId, sha]);
  git(attempt.repo, ['update-ref', ref, sha]);
  return sha;
}

export function promoteCandidate(attempt: Candidate, candidate: string, current: WorkOrder) {
  if (attempt.assignmentId !== current.assignmentId || attempt.inputDigest !== current.inputDigest)
    throw new Error('Superseded candidate assignment');
  const repo = attempt.repo;
  const sha = revision(repo, candidate);
  if (git(repo, ['show', '-s', '--format=%P', sha]).trim() !== attempt.base)
    throw new Error('Candidate parent differs from the recorded base');
  const paths = changedPaths(repo, attempt.base, sha);
  checkPaths(paths, current);
  const ref = 'refs/lattice/accepted/' + digest(current.runId);
  // CAS retries only rebuild the merge against newer, unrelated accepted work.
  for (let retry = 0; retry < 8; retry++) {
    let previous: string | undefined;
    try {
      previous = git(repo, ['rev-parse', '--verify', ref]).trim();
    } catch (error) {
      if ((error as { status: number }).status !== 128) throw error;
    }
    const start = previous ?? attempt.base;
    if (previous) {
      try {
        git(repo, ['merge-base', '--is-ancestor', sha, previous]);
        return previous;
      } catch (error) {
        if ((error as { status: number }).status !== 1) throw error;
      }
    }
    const collisions = git(repo, [
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      attempt.base,
      start,
      '--',
      ...paths,
    ]);
    if (collisions) throw new Error('Accepted base has changed for an owned file');
    const directory = mkdtempSync(join(tmpdir(), 'lattice-index-'));
    try {
      const env = { ...identity, GIT_INDEX_FILE: join(directory, 'index') };
      git(repo, ['read-tree', start], env);
      const patch = execFileSync(
        'git',
        ['-C', repo, 'diff', '--binary', '--full-index', '--no-renames', attempt.base, sha],
        { maxBuffer: 32 * 1024 * 1024 },
      );
      git(repo, ['apply', '--cached', '--binary', '-'], env, patch);
      const tree = git(repo, ['write-tree'], env).trim();
      const head =
        start === attempt.base
          ? sha
          : git(
              repo,
              ['commit-tree', tree, '-p', start, '-p', sha],
              env,
              'Accept Lattice candidate\n',
            ).trim();
      try {
        git(repo, ['update-ref', ref, head, previous ?? '0'.repeat(head.length)]);
        return head;
      } catch (error) {
        if (retry === 7 || !/cannot lock ref/i.test(String(error))) throw error;
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  throw new Error('Could not update accepted candidate');
}
export function closeAttempt(attempt: Candidate) {
  if (existsSync(attempt.directory)) git(attempt.repo, ['worktree', 'remove', '--force', attempt.directory]);
}

export function acceptReviewedHead(
  repo: string,
  runId: string,
  candidate: string,
  head: string,
  owned: string[],
) {
  revision(repo, candidate);
  revision(repo, head);
  git(repo, ['merge-base', '--is-ancestor', candidate, head]);
  const changed = changedPaths(repo, candidate, head);
  if (changed.some((path) => !owned.includes(path)))
    throw new Error('Reviewed repair modified a file outside the assignment');
  const ref = 'refs/lattice/accepted/' + digest(runId);
  const accepted = git(repo, ['rev-parse', '--verify', ref]).trim();
  if (accepted === head) return;
  git(repo, ['update-ref', ref, head, candidate]);
}
