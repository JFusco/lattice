import { DBOSClient } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { appVersion, phaseProfile } from '../../packages/orchestration/run.ts';
import type { Run, State } from '../../packages/orchestration/run.ts';
import { runDirectory, safeId } from '../../packages/contracts/private.ts';
import { activeRevision, generationWorkflowId } from '../../packages/orchestration/revisions.ts';
import { readDocument } from '../../packages/orchestration/documents.ts';
import type { LayoutInventory } from '../../packages/engines/composition/index.ts';
import { reviewedBuild } from './build.ts';

const APP = 'lattice-worker';
const QUEUE = 'lattice-work';
function dbUrl() {
  const url = process.env.DBOS_SYSTEM_DATABASE_URL;
  if (!url)
    throw new Error(
      'Set DBOS_SYSTEM_DATABASE_URL to the private PostgreSQL database used by the Lattice worker',
    );
  return url;
}
export async function withClient<T>(callback: (client: DBOSClient) => Promise<T>) {
  const client = await DBOSClient.create({ systemDatabaseUrl: dbUrl(), applicationName: APP });
  try {
    return await callback(client);
  } finally {
    await client.destroy();
  }
}
export async function worker() {
  const { DBOS } = await import('@dbos-inc/dbos-sdk');
  await import('./module-workflow.ts');
  const { closeReviewServers } = await import('./operations.ts');
  const version = appVersion();
  const systemDatabaseUrl = dbUrl();
  // Concurrent first launches otherwise race on the SDK's CREATE INDEX CONCURRENTLY migrations.
  // The session lock is released on disconnect, including after a worker is killed.
  const migrationConnection = new pg.Client({ connectionString: systemDatabaseUrl });
  await migrationConnection.connect();
  try {
    // A blocked SQL statement itself holds a snapshot that a concurrent index build can wait on.
    while (true) {
      const lock = await migrationConnection.query(
        "SELECT pg_try_advisory_lock(hashtext('lattice.dbos.migrations')) AS acquired",
      );
      if (lock.rows[0].acquired) break;
      await delay(200);
    }
    await DBOS.migrate(systemDatabaseUrl);
  } finally {
    await migrationConnection.end();
  }
  DBOS.setConfig({
    name: APP,
    applicationVersion: version,
    executorID: process.env.LATTICE_EXECUTOR_ID || 'local-' + version,
    systemDatabaseUrl,
    runMigrations: false,
    runAdminServer: false,
  });
  await DBOS.launch();
  await DBOS.registerQueue(QUEUE);
  console.log('Lattice worker ready (' + version + ')');
  await new Promise<void>((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  await closeReviewServers();
  await DBOS.shutdown();
}
export async function launch(run: Run) {
  const wait = Number(process.env.LATTICE_QUESTION_TIMEOUT_SECONDS ?? 300);
  if (!Number.isInteger(wait) || wait < 1 || wait > 86400)
    throw new Error('Question timeout must be 1–86400 seconds');
  const approval = await (await import('./approval.ts')).scopePreview(run);
  return withClient(async (client) => {
    for (const module of run.modules) {
      const revision = await activeRevision(run.id, module.id);
      await client.enqueue(
        {
          workflowName: 'lattice-module',
          workflowID: generationWorkflowId(run.id, module.id, revision),
          queueName: QUEUE,
          appVersion: run.version,
        },
        run,
        module,
        wait,
        revision,
      );
    }
    return {
      runId: run.id,
      mode: run.mode,
      version: run.version,
      status: 'submitted',
      scope: approval.scope,
      approvalCommand: 'lattice run approve ' + run.id + ' --scope-digest ' + approval.digest,
      target: run.target,
      modules: run.modules.map((m) => m.id),
    };
  });
}
export async function status(run: Run) {
  return withClient(async (client) => {
    const modules = await Promise.all(
      run.modules.map(async (module) => {
        const workflow = generationWorkflowId(run.id, module.id, await activeRevision(run.id, module.id));
        const handle = client.retrieveWorkflow(workflow);
        const status = await handle.getStatus();
        if (!status) return { moduleId: module.id, status: 'awaiting launch' };
        const state = await client.getEvent<State>(workflow, 'state', 0);
        return {
          moduleId: module.id,
          workflowStatus: status.status,
          ...state,
          ...(state?.order && { configured: phaseProfile(run, module, state.order.stage, state.taskId) }),
        };
      }),
    );
    const build = await reviewedBuild(run);
    let selected = null;
    if (build) {
      const inventory = await readDocument<LayoutInventory>(run.id, 'reviewed-layout-base', build.buildId);
      if (inventory) {
        const { getLayoutSelection } = await import('../../packages/adapters/storybook/storage.ts');
        selected = (await getLayoutSelection(runDirectory(run.id), build, inventory))?.receipt ?? null;
      }
    }
    return {
      runId: run.id,
      target: run.target,
      mode: run.mode,
      version: run.version,
      fallback: run.fallback,
      modules,
      build,
      selected,
      delivery: build ? await readDocument(run.id, 'current-delivery', build.buildId) : null,
    };
  });
}

export async function operation(action: string, id: string, version: string, heading?: string) {
  return withClient(async (client) => {
    const workflow = 'operation-' + randomUUID();
    const handle = await client.enqueue(
      { workflowName: 'lattice-operation', workflowID: workflow, queueName: QUEUE, appVersion: version },
      action,
      id,
      heading,
    );
    for (let attempt = 0; attempt < 30; attempt++) {
      const status = await handle.getStatus();
      if (status?.status === 'ERROR' || status?.status === 'SUCCESS') return handle.getResult();
      const value = await client.getEvent(workflow, 'response', 1);
      if (value !== null) return value;
    }
    throw new Error(
      'Worker operation is pending: ' + workflow + '. Inspect with lattice run operation ' + workflow + '.',
    );
  });
}
export async function requestAssetOperation(
  action: 'asset-import' | 'asset-lookup',
  name: string,
  intentDigest: string,
) {
  if (!/^[a-f0-9]{64}$/.test(intentDigest)) throw new Error('Expected asset intent digest');
  return operation(action, safeId(name), appVersion(), intentDigest);
}
export async function requestRegistrationCheck(name: string, manifestDigest: string) {
  if (!/^[a-f0-9]{64}$/.test(manifestDigest)) throw new Error('Expected manifest digest');
  return operation('registration-check', safeId(name), appVersion(), manifestDigest);
}
export async function requestTargetTest(name: string) {
  return operation('target-test', safeId(name), appVersion());
}
