import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

export async function checkTaskTypes(directory: string) {
  const run = promisify(execFile);
  const options = {
    cwd: directory,
    timeout: 120_000,
    maxBuffer: 2 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, CI: 'true' },
  };
  try {
    await run('pnpm', ['install', '--frozen-lockfile', '--ignore-workspace', '--ignore-scripts'], options);
  } catch {
    throw new Error('Could not install frozen starter dependencies for implementation typecheck');
  }
  try {
    await access(join(directory, 'node_modules', '.bin', 'tsc'));
  } catch {
    throw new Error('Implementation typecheck needs a local TypeScript dependency in the starter lockfile');
  }
  try {
    await run('pnpm', ['exec', 'tsc', '--noEmit', '--pretty', 'false'], options);
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    const diagnostics = [stdout, stderr].filter(Boolean).join('\n').split('\n')
      .filter((line) => /error TS\d+:/.test(line))
      .map((line) => line.replaceAll(directory + '/', ''));
    if (!diagnostics.length) throw new Error('Implementation typecheck did not complete');
    throw new Error('Implementation typecheck failed:\n' + diagnostics.join('\n').slice(0, 1600));
  }
}
