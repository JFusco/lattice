import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { enrollTarget, readTarget, syntheticTarget, targetScope } from './targets.ts';
import { CmsRegistry, type CmsProvider, type Connection } from './provider.ts';
import { inspectConnection, preparePage, deliverPage } from './registry.ts';
import { freezeAsset, runAssetOperation } from './assets.ts';
import { syntheticAssets } from './synthetic-assets.ts';

async function setup(t: TestContext) {
  const prev = process.env.LATTICE_HOME;
  const home = await mkdtemp(join(tmpdir(), 'lattice-registry-'));
  process.env.LATTICE_HOME = home;
  t.after(async () => {
    if (prev) process.env.LATTICE_HOME = prev;
    else delete process.env.LATTICE_HOME;
    await rm(home, { recursive: true, force: true });
  });
  return home;
}
const shared = {
  site: 'test',
  locale: 'en',
  route: '/field',
  starterRepository: 'starter',
  starterRevision: 'commit',
  editingHost: 'editing.example.invalid',
  stagingHost: 'staging.example.invalid',
  pipeline: 'test-stage',
};
const stack = {
  ...shared,
  name: 'stack',
  provider: 'contentstack',
  region: 'eu',
  environment: 'staging',
  environmentUid: 'bltenvironment',
  branch: 'main',
  credentials: { stackKey: 'env:STACK', management: 'env:MANAGE', delivery: 'env:DELIVERY' },
};
const opti = {
  ...shared,
  name: 'opti',
  provider: 'opti-saas',
  applicationKey: 'app',
  environment: 'integration',
  credentials: { management: 'env:OPTIMIZELY' },
};
test('a Contentstack connection checks its regional stack environment and delivery credentials independently', async (t) => {
  await setup(t);
  enrollTarget(stack);
  assert.throws(() => enrollTarget({ ...stack, region: 'unknown' }), /region/);
  assert.throws(() => enrollTarget({ ...stack, collection: 'sitecore-field' }), /Unknown property/);
  let different = false;
  const urls: string[] = [];
  const transport: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    urls.push(url.host);
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.method ?? 'GET', 'GET');
    const headers = new Headers(options?.headers);
    assert.equal(headers.get('branch'), 'main');
    assert.equal(headers.get('api_key'), 'stack-token');
    if (url.host === 'eu-api.contentstack.com') {
      assert.equal(headers.get('authorization'), 'management-token');
      assert.equal(url.pathname, '/v3/environments/staging');
      return Response.json({
        environment: { name: 'staging', uid: different ? 'bltwrong' : 'bltenvironment' },
      });
    }
    assert.equal(headers.get('access_token'), 'delivery-token');
    assert.equal(headers.get('authorization'), null);
    assert.equal(url.searchParams.get('environment'), 'staging');
    return Response.json({ content_types: [] });
  };
  const env = { STACK: 'stack-token', MANAGE: 'management-token', DELIVERY: 'delivery-token' };
  const report = await inspectConnection('stack', env, transport);
  assert.ok(report.checks.every((c) => c.status === 'passed'));
  assert.deepEqual(urls, ['eu-api.contentstack.com', 'eu-cdn.contentstack.com']);
  different = true;
  urls.length = 0;
  assert.equal((await inspectConnection('stack', env, transport)).identity, null);
  assert.deepEqual(urls, ['eu-api.contentstack.com']);
  await assert.rejects(preparePage('run', 'stack'), /Contentstack.*no qualified writer/);
});
test('opti-saas CLI alias canonicalizes provider-specific enrollment; runtime verifies application host and locale only', async (t) => {
  await setup(t);
  const { provider: _, ...input } = opti;
  const cli = spawnSync(
    process.execPath,
    ['apps/cli/lattice.ts', 'target', 'connect', 'opti', '--provider', 'opti-saas', '--stdin'],
    { input: JSON.stringify(input), encoding: 'utf8' },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).provider, 'optimizely-saas');
  assert.equal(readTarget('opti').provider, 'optimizely-saas');
  const scope = targetScope('opti');
  assert.equal(scope.applicationKey, 'app');
  assert.ok(!('credentials' in scope) && !('collection' in scope));
  let mismatched = false;
  const transport: typeof fetch = async (input, opts) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'api.cms.optimizely.com');
    if (url.pathname === '/oauth/token') {
      assert.deepEqual(JSON.parse(String(opts?.body)), {
        client_id: 'user',
        client_secret: 'private-key',
        grant_type: 'client_credentials',
      });
      return Response.json({ access_token: 'short-lived' });
    }
    assert.equal(new Headers(opts?.headers).get('Authorization'), 'Bearer short-lived');
    if (url.pathname === '/v1/applications/app')
      return Response.json({
        key: 'app',
        hosts: [{ authority: mismatched ? 'wrong.invalid' : shared.stagingHost }],
      });
    assert.equal(url.pathname, '/v1/manifest');
    return Response.json({ contentTypes: [], locales: [{ key: 'en' }] });
  };
  const env = { OPTIMIZELY: JSON.stringify({ clientId: 'user', clientSecret: 'private-key' }) };
  const report = await inspectConnection('opti', env, transport);
  assert.equal(report.identity?.applicationKey, 'app');
  assert.match(report.capabilities.environment, /tier/);
  assert.doesNotMatch(JSON.stringify(report), /private-key|short-lived/);
  mismatched = true;
  assert.ok((await inspectConnection('opti', env, transport)).checks.every((c) => c.status === 'blocked'));
  await assert.rejects(
    deliverPage('run', 'opti', {
      build: { runId: 'run', target: 'opti', buildId: 'b', commit: 'ref', storybookDir: 'private' },
    }),
    /Optimizely CMS.*no qualified writer/,
  );
});
test('register a provider with its own collection identity and delivery evidence without editing worker dispatch', async (t) => {
  await setup(t);
  type Library = Connection & { catalogue: string };
  const registry = new CmsRegistry();
  const plugin: CmsProvider<Library> = {
    id: 'library',
    label: 'Library',
    fields: ['catalogue'],
    credentials: [],
    async inspect(t) {
      return {
        target: t.name,
        provider: t.provider,
        identity: { catalogue: t.catalogue },
        checks: [],
        capabilities: {},
      };
    },
    async deliver(runId, targetName) {
      return { runId, targetName, status: 'open', reason: 'catalogue is pending' };
    },
  };
  registry.register(plugin);
  enrollTarget(
    { ...shared, name: 'books', provider: 'library', catalogue: 'volumes', credentials: {} },
    registry,
  );
  assert.deepEqual((await inspectConnection('books', {}, fetch, registry)).identity, {
    catalogue: 'volumes',
  });
  const result = await deliverPage(
    'run',
    'books',
    { build: { runId: 'run', target: 'books', buildId: 'b', commit: 'ref', storybookDir: 'private' } },
    registry,
  );
  assert.equal(result.status, 'open');
  assert.throws(() => registry.register(plugin), /Duplicate/);
});
test('native media reads verify provenance, locale and scope; repeated imports reuse the original object', async (t) => {
  const directory = await setup(t);
  const c = syntheticTarget('media');
  enrollTarget(c);
  const path = join(directory, 'asset.txt');
  await writeFile(path, 'Synthetic content.');
  const source = { sourceId: 'attachment', revision: '1', locale: 'en', scope: 'pilot-media' };
  const digest = await freezeAsset('media', path, source);
  assert.equal((await runAssetOperation('asset-lookup', 'media', digest)).status, 'missing');
  const first = await runAssetOperation('asset-import', 'media', digest);
  const next = await runAssetOperation('asset-import', 'media', digest);
  const lookup = await runAssetOperation('asset-lookup', 'media', digest);
  assert.equal(next.reused, true);
  assert.deepEqual(first.asset, next.asset);
  assert.deepEqual(lookup.asset, first.asset);
  assert.equal(first.asset?.sourceId, source.sourceId);
  await assert.rejects(freezeAsset('media', path, { ...source, locale: 'fr' }), /locale differs/);
  const foreign = await freezeAsset('media', path, { ...source, scope: 'different-root' });
  assert.notEqual(
    (await runAssetOperation('asset-import', 'media', foreign)).asset?.nativeId,
    first.asset?.nativeId,
  );
  const read = syntheticAssets.read;
  t.mock.method(syntheticAssets, 'read', async (c: Connection, id: string) => ({
    ...(await read(c, id)),
    locale: 'fr',
  }));
  await assert.rejects(runAssetOperation('asset-lookup', 'media', digest), /read-back/);
  enrollTarget(opti);
  await assert.rejects(
    runAssetOperation('asset-import', 'opti', digest),
    /Optimizely CMS.*qualified media store/,
  );
});
