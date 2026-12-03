import { execFile, fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { privateRoot, runDirectory } from '../../contracts/private.ts';
import { enrollTarget, syntheticTarget } from '../cms/targets.ts';
import { runBrowserDelivery } from '../deployment/browser-check.ts';
import { generateSyntheticStarter } from './generate.ts';

const execute = promisify(execFile);
const usage = 'lattice demo [--output DIRECTORY] [--carousel] [--serve]';
interface Options {
  output?: string;
  serve: boolean;
  carousel: boolean;
}
function parseOptions(args: string[]): Options {
  const options: Options = { serve: false, carousel: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--serve') options.serve = true;
    else if (args[i] === '--carousel') options.carousel = true;
    else if (args[i] === '--output' && args[i + 1] && !args[i + 1].startsWith('-'))
      options.output = resolve(args[++i]);
    else throw Error('Usage: ' + usage);
  }
  return options;
}
export async function demoCommands(args: string[]) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage);
    return;
  }
  const { output, serve, carousel } = parseOptions(args);
  const parent = output ?? join(privateRoot(), 'demos');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(parent, 'site-'));
  const starter = join(directory, 'starter');
  const runId = 'demo-' + randomUUID();
  const targetName = runId;
  const checks: { name: string; log: string }[] = [];
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', STORYBOOK_DISABLE_TELEMETRY: '1' };
  async function checked(name: string, bin: string, argv: string[]) {
    const log = join(directory, name + '.log');
    try {
      const { stdout, stderr } = await execute(bin, argv, {
        cwd: starter,
        env,
        maxBuffer: 12 * 1024 * 1024,
      });
      await writeFile(log, stdout + stderr, { mode: 0o600 });
      checks.push({ name, log: basename(log) });
      return stdout.trim();
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string; message: string };
      await writeFile(log, (failure.stdout ?? '') + (failure.stderr ?? '') + '\n' + failure.message, {
        mode: 0o600,
      });
      throw Error(name + ' failed. See ' + log);
    }
  }

  console.log('1. Generating a private synthetic starter in ' + directory);
  await generateSyntheticStarter(starter, { carousel });
  await checked('install', 'pnpm', ['install', '--frozen-lockfile', '--ignore-workspace']);
  await checked('initialize', 'git', ['init', '-q']);
  await checked('stage-source', 'git', ['add', '.']);
  await checked('snapshot', 'git', [
    '-c',
    'user.name=Lattice demo',
    '-c',
    'user.email=demo@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'Snapshot synthetic starter',
  ]);
  const commit = await checked('revision', 'git', ['rev-parse', 'HEAD']);

  console.log('2. Running unit tests and building the Next.js site and Storybook');
  await checked('unit', 'pnpm', [
    'run',
    'test:unit',
    '--reporter=json',
    '--outputFile=' + join(directory, 'unit.json'),
  ]);
  await Promise.all([
    checked('next-build', 'pnpm', ['run', 'build']),
    checked('storybook-build', 'pnpm', ['run', 'build-storybook']),
  ]);
  console.log('3. Exercising the generated component in Chromium and saving a Storybook layout');
  await checked('browser-install', 'pnpm', ['exec', 'playwright', 'install', 'chromium']);
  await checked('browser', 'pnpm', ['run', 'test:browser']);
  const modified = await checked('source-readback', 'git', ['status', '--porcelain']);
  if (modified)
    throw Error(
      'The generated builds changed the source snapshot. See ' + join(directory, 'source-readback.log'),
    );
  enrollTarget(syntheticTarget(targetName));
  const delivered = await runBrowserDelivery({ starter, runId, targetName, directory, commit });
  const screenshot = join(runDirectory(runId), 'staging-render.png');
  const result = {
    provenance: 'synthetic fixture',
    formalReview: 'not run',
    runId,
    targetName,
    commit,
    lockDigest: createHash('sha256')
      .update(await readFile(join(starter, 'pnpm-lock.yaml')))
      .digest('hex'),
    status: delivered.status,
    draft: delivered.selection,
    nextBuildId: delivered.verification.nextBuildId,
    checks,
    runDirectory: runDirectory(runId),
    starter,
    selectedStory: join(directory, 'selected-story.png'),
    stagingScreenshot: screenshot,
    deliveryReceipt: join(directory, 'staging-receipt.json'),
    unitResults: join(directory, 'unit.json'),
  };
  const receipt = join(directory, 'demo.json');
  await writeFile(receipt, JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  console.log('4. Verified the saved layout and edited heading on the running Next.js page.\n' + receipt);
  if (!serve) return result;
  const snapshot = delivered.confirmation;
  const content = { ...structuredClone(snapshot.page.inventory), pageTitle: snapshot.page.title };
  for (const item of content.placements) {
    const source = snapshot.datasources.find((ds) => ds.id === item.datasourceId);
    if (source) item.fields = { heading: { value: source.heading } };
  }
  const file = join(directory, 'published-page.json');
  await writeFile(file, JSON.stringify(content), { mode: 0o600 });
  const app = fork(new URL('../deployment/next-host.mjs', import.meta.url), [], {
    cwd: starter,
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: {
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      PATH: process.env.PATH,
      HOME: directory,
      LATTICE_SITE_CONTENT: file,
    },
  });
  const stop = () => app.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const [ready] = await Promise.race([
      once(app, 'message'),
      once(app, 'exit').then(() => {
        throw Error('Preview could not start');
      }),
    ]);
    console.log('Published demo page at http://127.0.0.1:' + ready.port + content.route);
    await once(app, 'exit');
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (app.exitCode === null && app.signalCode === null) app.kill();
  }
  return result;
}
