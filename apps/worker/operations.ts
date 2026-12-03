import { DBOS } from '@dbos-inc/dbos-sdk';
import { once } from 'node:events';
import { runDirectory } from '../../packages/contracts/private.ts';
import { loadRun } from '../../packages/orchestration/run.ts';
import { reviewedBuild } from './build.ts';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { storeDocument, replaceDocument } from '../../packages/orchestration/documents.ts';
import { digest } from '../../packages/contracts/agents/index.ts';
import { writeFile, rename } from 'node:fs/promises';

const servers = new Map<string, { server: Server; issueSession: () => string }>();
async function operate(
  action:
    | 'target-test'
    | 'register'
    | 'arrange'
    | 'deliver'
    | 'registration-check'
    | 'asset-lookup'
    | 'asset-import',
  id: string,
  heading?: string,
) {
  if (action === 'target-test')
    return (await import('../../packages/adapters/cms/registry.ts')).inspectConnection(id);
  if (action === 'asset-import' || action === 'asset-lookup') {
    return (await import('../../packages/adapters/cms/assets.ts')).runAssetOperation(action, id, heading!);
  }
  if (action === 'registration-check') {
    const { checkConnectionRegistration } = await import('../../packages/adapters/cms/registry.ts');
    return checkConnectionRegistration(id, heading!);
  }
  const run = await loadRun(id);
  const target = (await import('../../packages/adapters/cms/targets.ts')).readTarget(run.target);
  const approval = await (await import('./approval.ts')).approvedScope(run);
  const build = await reviewedBuild(run);
  if (!build || build.runId !== run.id || build.target !== target.name)
    throw new Error('A build with a completed Claude review and passing Figma and browser checks is required');
  const registry = await import('../../packages/adapters/cms/registry.ts');
  if (action === 'register') {
    if (!run.registration) throw new Error('No exact module registration is enrolled for this run');
    return registry.registerConnectionModule(run.target, {
      runId: run.id,
      ...run.registration,
      approvalDigest: approval.digest,
    });
  }
  if (action === 'deliver') {
    const result = await registry.deliverPage(run.id, target.name, { build, editHeading: heading });
    await storeDocument(id, 'delivery-receipt', digest(result), result);
    await replaceDocument(id, 'current-delivery', build.buildId, result);
    const file = join(runDirectory(id), 'delivery-receipt.json');
    const temp = file + '.' + randomUUID();
    await writeFile(temp, JSON.stringify(result), { mode: 0o600 });
    await rename(temp, file);
    return result;
  }
  if (build.previewChecks) {
    const { storybookFingerprint } = await import('../../packages/adapters/storybook/preview-artifact.ts');
    if (await storybookFingerprint(build.storybookDir) !== build.previewChecks.storybookFingerprint)
      throw new Error('Storybook assets differ from the verified preview');
  }
  const inventory = await registry.preparePage(run.id, target.name);
  await storeDocument(id, 'reviewed-layout-base', build.buildId, inventory);
  const { createLayoutReviewServer, activateReviewedBuild } =
    await import('../../packages/adapters/storybook/worker.ts');
  let session = servers.get(build.buildId);
  if (!session) {
    const current = await reviewedBuild(run);
    if (current?.buildId !== build.buildId) throw new Error('Reviewed build was superseded during setup');
    await activateReviewedBuild(runDirectory(run.id), build, inventory);
    const created = createLayoutReviewServer({
      directory: runDirectory(run.id),
      build,
      inventory,
      readInventory: async () => {
        if ((await reviewedBuild(run))?.buildId !== build.buildId)
          throw new Error('The reviewed build has changed');
        return registry.readCurrentLayout(run.id, target.name);
      },
    });
    await created.ready;
    created.server.listen(0, '127.0.0.1');
    await once(created.server, 'listening');
    session = created;
    servers.set(build.buildId, created);
  }
  const address = session.server.address();
  if (!address || typeof address === 'string') throw new Error('Review session has no loopback port');
  return {
    buildId: build.buildId,
    url: 'http://127.0.0.1:' + address.port + '/session/' + session.issueSession(),
  };
}
export const workerOperation = DBOS.registerWorkflow(
  async (
    action:
      | 'target-test'
      | 'register'
      | 'arrange'
      | 'deliver'
      | 'registration-check'
      | 'asset-import'
      | 'asset-lookup',
    id: string,
    heading?: string,
  ) => {
    const value = await DBOS.runStep(() => operate(action, id, heading), { name: action });
    await DBOS.setEvent('response', value);
    return value;
  },
  { name: 'lattice-operation' },
);
export async function closeReviewServers() {
  for (const item of servers.values()) {
    item.server.close();
    item.server.closeAllConnections();
  }
  servers.clear();
}
