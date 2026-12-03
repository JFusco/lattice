import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enrollTarget, readTarget, syntheticTarget, type Target } from './targets.ts';
import { syntheticAccess, testTarget } from './test-target.ts';

test('connections isolate worker credentials and surface expiry, rotation, and a mismatched environment', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'lattice-targets-'));
  const old = process.env.LATTICE_HOME;
  process.env.LATTICE_HOME = home;
  t.after(async () => {
    if (old === undefined) delete process.env.LATTICE_HOME;
    else process.env.LATTICE_HOME = old;
    await rm(home, { recursive: true, force: true });
  });
  const one = syntheticTarget('alpha'),
    two = syntheticTarget('beta');
  one.credentials.authoring = 'env:ALPHA_AUTHORING';
  enrollTarget(one);
  enrollTarget(two);
  assert.deepEqual(readTarget('alpha'), one);
  assert.throws(() => enrollTarget({ ...one, environment: 'other' }), /different settings/);
  assert.throws(
    () =>
      enrollTarget({
        ...one,
        name: 'secret',
        credentials: { ...one.credentials, edge: 'raw-private-value' },
      }),
    /reference/,
  );
  const missing = await testTarget('alpha', {});
  assert.match(missing.checks.find((c) => c.operation === 'authoring')!.detail, /alpha authoring.*worker/);
  assert.equal(
    (await testTarget('beta', {})).checks.every((c) => c.status === 'passed'),
    true,
  );
  assert.equal(
    (await testTarget('alpha', { ALPHA_AUTHORING: 'alpha/authoring/1' })).checks.every(
      (c) => c.status === 'passed',
    ),
    true,
  );
  syntheticAccess(one, (s) => {
    s.versions.authoring = 2;
  });
  const expired = await testTarget('alpha', { ALPHA_AUTHORING: 'alpha/authoring/1' });
  assert.match(expired.checks.find((c) => c.operation === 'authoring')!.detail, /expired/);
  assert.equal(
    (await testTarget('alpha', { ALPHA_AUTHORING: 'alpha/authoring/2' })).checks.every(
      (c) => c.status === 'passed',
    ),
    true,
  );
  syntheticAccess(one, (s) => {
    s.environment = 'other';
  });
  assert.equal(
    (await testTarget('alpha', {})).checks.every((c) => c.status === 'blocked'),
    true,
  );
});

test('Sitecore worker probes vendor identity and the scoped read APIs without sending mutations', async (t) => {
  const old = process.env.LATTICE_HOME;
  const home = await mkdtemp(join(tmpdir(), 'lattice-probes-'));
  process.env.LATTICE_HOME = home;
  t.after(async () => {
    if (old === undefined) delete process.env.LATTICE_HOME;
    else process.env.LATTICE_HOME = old;
    await rm(home, { recursive: true, force: true });
  });
  const target: Target = {
    ...syntheticTarget('private'),
    provider: 'sitecoreai',
    credentials: { authoring: 'env:AUTH', publishing: 'env:PUB', edge: 'env:EDGE', deployment: 'env:DEPLOY' },
  };
  enrollTarget(target);
  const environment = { AUTH: 'sample-a', PUB: 'sample-p', EDGE: 'sample-e', DEPLOY: 'sample-d' };
  const sent: string[] = [];
  let tier = 'Non-Production';
  const transport: typeof fetch = async (input, options) => {
    const url = String(input);
    const headers = new Headers(options?.headers);
    sent.push(url);
    assert.equal(options?.redirect, 'error');
    if (url.includes('/environments/')) {
      assert.equal(headers.get('authorization'), 'Bearer sample-d');
      return Response.json({
        id: target.environment,
        projectId: target.project,
        organizationId: target.organization,
        tenantType: tier,
        isDeleted: false,
        host: 'cm.example.invalid',
        lastSuccessfulDeploymentId: 'd1',
      });
    }
    if (url.includes('/deployments/'))
      return Response.json({
        id: 'd1',
        commitId: 'abc',
        buildId: 'b1',
        environmentId: target.environment,
        projectId: target.project,
        organizationId: target.organization,
        isDeploymentFailed: false,
        isCanceled: false,
        deploymentCompletedAt: '2025-11-30',
      });
    const body = JSON.parse(String(options?.body));
    assert.match(body.query, /^query /);
    if (url.startsWith('https://edge-platform.sitecorecloud.io/')) {
      assert.equal(headers.get('authorization'), null);
      assert.equal(headers.get('sc_apikey'), 'sample-e');
      assert.deepEqual(body.variables, { site: target.site, route: target.route, language: target.locale });
      return Response.json({ data: { layout: null } });
    }
    assert.equal(new URL(url).host, 'cm.example.invalid');
    assert.equal(
      headers.get('authorization'),
      body.query.includes('canPublish') ? 'Bearer sample-p' : 'Bearer sample-a',
    );
    return Response.json({
      data: { item: { itemId: 'item1', path: '/sitecore/content/examples', canPublish: true } },
    });
  };
  const report = await testTarget(target.name, environment, transport);
  assert.deepEqual(
    report.checks.map((c) => c.status),
    ['passed', 'passed', 'blocked', 'passed', 'passed'],
  );
  assert.match(report.checks[2].detail, /revision selection/);
  assert.doesNotMatch(JSON.stringify(report), /sample-[aped]/);
  sent.length = 0;
  tier = 'Production';
  assert.equal(
    (await testTarget(target.name, environment, transport)).checks.every((c) => c.status === 'blocked'),
    true,
  );
  assert.equal(sent.length, 1);
});
