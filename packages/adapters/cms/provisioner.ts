import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
import { privateRoot } from '../../contracts/private.ts';
import { readNativeTarget } from './targets.ts';
import { accessToken, clientPair, workerCredential } from './worker-access.ts';
import { environmentIdentity } from './sitecore.ts';

function hash(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}
function helper() {
  const directory = process.env.LATTICE_PROVISIONER_PATH;
  const revision = process.env.LATTICE_PROVISIONER_REVISION;
  if (!directory || !isAbsolute(directory) || !revision || !/^[0-9a-f]{40}$/.test(revision))
    throw new Error('Configure LATTICE_PROVISIONER_PATH and its reviewed LATTICE_PROVISIONER_REVISION.');
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', directory, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
  if (git('rev-parse', 'HEAD') !== revision || git('status', '--porcelain', '--', 'src'))
    throw new Error('Provisioner sources differ from the configured revision.');
  return { entry: join(directory, 'src', 'cli.cjs'), revision };
}

async function execute(
  name: string,
  mode: 'plan' | 'check',
  bytes: Buffer,
  environment: Record<string, string> = {},
) {
  const target = readNativeTarget(name, 'sitecoreai');
  if (target.provider !== 'sitecoreai')
    throw new Error('The Sitecore manifest helper requires a SitecoreAI enrollment.');
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Manifest exceeds 2 MiB.');
  const { entry, revision } = helper();
  const manifest = JSON.parse(bytes.toString());
  if (!manifest || typeof manifest.slug !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(manifest.slug))
    throw new Error('Manifest needs a safe component slug.');
  const digest = hash(bytes);
  const directory = join(privateRoot(), 'registrations', target.name, digest);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, 'manifest.json');
  try {
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || hash(await readFile(file)) !== digest)
      throw error;
  }
  const temp = await mkdtemp(join(tmpdir(), 'lattice-manifest-'));
  try {
    await writeFile(join(temp, 'manifest.json'), bytes, { mode: 0o600 });
    try {
      execFileSync(process.execPath, [entry, mode, 'manifest.json', '--no-tsx'], {
        cwd: temp,
        timeout: 120000,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH, HOME: temp, TMPDIR: temp, ...environment },
      });
    } catch {
      throw new Error(
        target.name +
          ' registration ' +
          mode +
          ' failed. Check the manifest, its scoped paths and helper configuration.',
      );
    }
    const plan = await readFile(join(temp, manifest.slug + '.plan.json'));
    const ops = JSON.parse(plan.toString()).ops;
    if (!Array.isArray(ops)) throw new Error('The provisioner returned no operation list.');
    const planDigest = hash(plan);
    const receipt = {
      target: target.name,
      manifestDigest: digest,
      component: manifest.component,
      provisionerRevision: revision,
      planDigest,
      operations: ops.length,
      mode,
    };
    await writeFile(join(directory, planDigest + '.plan.json'), plan, { mode: 0o600 });
    return receipt;
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}

export async function planRegistration(name: string, path: string) {
  return execute(name, 'plan', await readFile(await realpath(path)));
}

export async function checkRegistration(name: string, digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Expected the frozen manifest digest.');
  const target = readNativeTarget(name, 'sitecoreai');
  if (target.provider !== 'sitecoreai')
    throw new Error('Read-only registration requires a SitecoreAI connection.');
  const bytes = await readFile(join(privateRoot(), 'registrations', target.name, digest, 'manifest.json'));
  if (hash(bytes) !== digest) throw new Error('Frozen registration manifest changed.');
  const token = await accessToken(workerCredential(target, 'deployment'), fetch);
  const identity = await environmentIdentity(target, token);
  const { clientId, clientSecret } = clientPair(workerCredential(target, 'authoring'));
  return execute(name, 'check', bytes, {
    SITECORE_AUTHORING_CLIENT_ID: clientId,
    SITECORE_AUTHORING_CLIENT_SECRET: clientSecret,
    SITECORE_AUTHORING_ENDPOINT: identity.host + '/sitecore/api/authoring/graphql/v1',
  });
}
