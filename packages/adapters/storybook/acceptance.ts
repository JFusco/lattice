import { execFile, spawn } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { withStorybookServer } from './preview-server.ts';

const exec = promisify(execFile);

async function withNextServer<T>(directory: string, env: NodeJS.ProcessEnv, work: (url: string) => Promise<T>) {
  const app = spawn(process.execPath, [
    join(directory, 'node_modules/next/dist/bin/next'),
    'start', '--hostname', '127.0.0.1', '--port', '0',
  ], { cwd: directory, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let output = '';
  let spawnError: Error | undefined;
  app.stdout.setEncoding('utf8').on('data', (chunk) => { output = (output + chunk).slice(-4096); });
  app.on('error', (error) => { spawnError = error; });
  const closed = new Promise<void>((resolve) => { app.once('close', () => resolve()); });
  try {
    for (let poll = 0; poll < 100; poll++) {
      if (spawnError || app.exitCode !== null || app.signalCode !== null) break;
      const address = /Local:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
      const ready = address && await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(500) })
        .then(async (response) => { await response.body?.cancel(); return true; }, () => false);
      if (ready) return await work(address + '/');
      await delay(100);
    }
    throw new Error('The built Next application could not start for browser acceptance');
  } finally {
    app.kill();
    await Promise.race([closed, delay(1500, undefined, { ref: false }).then(() => {
      if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL');
    })]);
    await closed;
  }
}

export async function runBrowserAcceptance(directory: string, storybookDir: string, files: readonly string[]) {
  if (!files.length) throw new Error('Enroll browser acceptance tests before handing off the preview');
  const paths = await Promise.all(files.map(async (file) => {
    const path = join(directory, file);
    if (!(await lstat(path)).isFile()) throw new Error('Browser test is not a regular file: ' + file);
    return realpath(path);
  }));
  const reporter = fileURLToPath(new URL('./acceptance-reporter.ts', import.meta.url));
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    CI: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  return withStorybookServer(storybookDir, (storybook) => withNextServer(directory, env, async (app) => {
    let output: string;
    try {
      const result = await exec(process.execPath, [
        '--test', '--test-reporter', reporter, ...paths,
      ], {
        cwd: directory,
        env: { ...env, LATTICE_STORYBOOK_URL: storybook, LATTICE_APP_URL: app },
        timeout: 300_000,
        maxBuffer: 4 * 1024 * 1024,
      });
      output = result.stdout;
    } catch {
      throw new Error('Browser acceptance failed for ' + files.join(', '));
    }
    const summary = JSON.parse(output) as { files: [string, string[]][]; counts: { skipped: number; todo: number } };
    const normalized = new Map(await Promise.all(summary.files.map(async ([path, titles]) => [await realpath(path), titles] as const)));
    if (paths.some((path) => !normalized.get(path)?.length) || summary.counts.skipped !== 0 || summary.counts.todo !== 0)
      throw new Error('Every enrolled browser file must execute passing tests with no skips or TODOs');
    const titles = paths.flatMap((path) => normalized.get(path)!);
    return { files, passed: titles.length, titles };
  }));
}
