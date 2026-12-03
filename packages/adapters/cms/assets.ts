import { createHash, randomUUID } from 'node:crypto';
import { readFile, mkdir, writeFile, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { privateRoot, safeId } from '../../contracts/private.ts';
import { connectionAdapter, inspectConnection } from './registry.ts';
import { builtinProviders } from './providers.ts';
import type { AssetSource, CmsRegistry, NativeAsset } from './provider.ts';

const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const directory = (name: string) => join(privateRoot(), 'asset-intents', safeId(name));
async function immutable(path: string, bytes: Buffer | string) {
  const temp = path + '.' + randomUUID();
  await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
  try {
    try {
      await link(temp, path);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== 'EEXIST' ||
        !(await readFile(path)).equals(Buffer.from(bytes))
      )
        throw error;
    }
  } finally {
    await unlink(temp);
  }
}
export async function freezeAsset(
  name: string,
  file: string,
  source: Omit<AssetSource, 'digest'>,
  registry: CmsRegistry = builtinProviders,
) {
  const { connection } = connectionAdapter(name, registry);
  for (const key of ['sourceId', 'revision', 'locale', 'scope'] as const) {
    if (typeof source[key] !== 'string' || !source[key].trim() || source[key].length > 1024)
      throw new Error('Asset requires ' + key + '.');
  }
  if (source.locale !== connection.locale) throw new Error('Asset locale differs from enrollment.');
  const bytes = await readFile(file);
  const dir = directory(name);
  const payload = JSON.stringify({
    sourceId: source.sourceId,
    revision: source.revision,
    locale: source.locale,
    scope: source.scope,
    digest: hash(bytes),
  });
  const digest = hash(payload);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await immutable(join(dir, hash(bytes) + '.bin'), bytes);
  await immutable(join(dir, digest + '.json'), payload);
  return digest;
}
export async function runAssetOperation(
  action: 'asset-import' | 'asset-lookup',
  name: string,
  intentDigest: string,
  registry: CmsRegistry = builtinProviders,
) {
  const { provider, connection } = connectionAdapter(name, registry);
  if (!provider.assets)
    throw new Error(
      provider.label +
        ' native asset ' +
        action.slice(6) +
        ' requires a qualified media store and read-back.',
    );
  if (!/^[a-f0-9]{64}$/.test(intentDigest)) throw new Error('Expected an immutable asset intent digest.');
  const payload = await readFile(join(directory(name), intentDigest + '.json'));
  if (hash(payload) !== intentDigest) throw new Error('Asset intent changed.');
  const source: AssetSource = JSON.parse(payload.toString());
  if (source.locale !== connection.locale) throw new Error('Asset locale differs from enrollment.');
  const report = await inspectConnection(name, process.env, fetch, registry);
  if (
    !report.identity ||
    report.checks.some((c) => c.status === 'blocked' && ['identity', 'authoring'].includes(c.operation))
  )
    throw new Error('Native asset operation requires a verified authoring connection.');
  let asset = await provider.assets.lookup(connection, source);
  const reused = Boolean(asset);
  if (!asset && action === 'asset-lookup') return { status: 'missing' as const, intentDigest };
  if (!asset) {
    const bytes = await readFile(join(directory(name), source.digest + '.bin'));
    if (hash(bytes) !== source.digest) throw new Error('Asset bytes changed.');
    asset = await provider.assets.import(connection, source, bytes);
  }
  const result = await provider.assets.read(connection, asset.nativeId);
  const expected: NativeAsset = {
    ...source,
    target: name,
    provider: provider.id,
    nativeId: asset.nativeId,
    nativeRevision: asset.nativeRevision,
  };
  if (!asset.nativeId || !asset.nativeRevision || !isDeepStrictEqual(result, expected))
    throw new Error(
      'Native asset read-back does not match the requested target, scope, locale and source revision.',
    );
  return { status: 'verified' as const, intentDigest, reused, asset: result };
}
