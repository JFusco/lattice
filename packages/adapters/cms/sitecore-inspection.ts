import { readDeployment } from '../deployment/sitecore.ts';
import { accessToken, workerCredential } from './worker-access.ts';
import {
  environmentIdentity,
  readCollection,
  readDeliveryLayout,
  sitecoreWriteCapabilities,
} from './sitecore.ts';
import type { Target } from './sitecore-target.ts';
import { inspectReport, probe, type WorkerAccess } from './provider.ts';

export async function inspectSitecore(target: Target, { environment, transport }: WorkerAccess) {
  const report = inspectReport(target, {
    ...sitecoreWriteCapabilities,
    assets: 'Private media root, native asset ownership and revision read-back require qualification.',
  });
  const credential = (role: 'deployment' | 'authoring' | 'publishing') =>
    accessToken(workerCredential(target, role, environment), transport);
  let identity: Awaited<ReturnType<typeof environmentIdentity>> | undefined;
  await probe(report, 'identity', async () => {
    identity = await environmentIdentity(target, await credential('deployment'), transport);
    report.identity = identity;
    return 'Resolved the enrolled nonproduction destination.';
  });
  for (const role of ['authoring', 'publishing', 'edge', 'deployment'] as const) {
    await probe(report, role, async () => {
      if (!identity) throw new Error('Enrolled environment identity unresolved.');
      if (role === 'authoring')
        return (
          'Read collection ' +
          (await readCollection(target, identity.host, await credential(role), false, transport)) +
          '.'
        );
      if (role === 'publishing') {
        await readCollection(target, identity.host, await credential(role), true, transport);
        throw new Error(
          'Collection canPublish verified. Exact revision selection or protection is unqualified.',
        );
      }
      if (role === 'edge') {
        const layout = await readDeliveryLayout(
          target,
          workerCredential(target, role, environment),
          transport,
        );
        return layout
          ? 'Delivery returned the enrolled route.'
          : 'Delivery accepted the scoped query. The route has no published layout.';
      }
      const result = await readDeployment(target, identity.deploymentId, await credential(role), transport);
      return 'Read deployment ' + result.id + ' at commit ' + result.commit + '.';
    });
  }
  return report;
}
