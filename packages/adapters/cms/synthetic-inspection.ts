import { join } from 'node:path';
import { privateRoot } from '../../contracts/private.ts';
import { RecordStore } from './record-store.ts';
import { roles, type AccessRole, type Target } from './sitecore-target.ts';
import { workerCredential } from './worker-access.ts';
import { inspectReport, probe, type WorkerAccess } from './provider.ts';
export type SyntheticAccess = { environment: string; versions: Record<AccessRole, number> };

export function syntheticAccess(target: Target, update?: (state: SyntheticAccess) => void): SyntheticAccess {
  if (target.provider !== 'synthetic') throw new Error('Fixture access is synthetic only.');
  const db = new RecordStore(join(privateRoot(), 'synthetic', target.name, 'access.sqlite'));
  try {
    return db.transaction(() => {
      const state = db.read<SyntheticAccess>('authority') ?? {
        environment: target.environment,
        versions: { authoring: 1, publishing: 1, edge: 1, deployment: 1 },
      };
      update?.(state);
      db.set('authority', state);
      return state;
    });
  } finally {
    db.close();
  }
}

export async function inspectSynthetic(target: Target, { environment }: WorkerAccess) {
  const state = syntheticAccess(target);
  const report = inspectReport(target);
  function authorized(role: AccessRole) {
    const value = workerCredential(target, role, environment);
    if (value !== [target.name, role, state.versions[role]].join('/'))
      throw new Error('Synthetic credential expired or belongs to another connection or operation.');
  }
  await probe(report, 'identity', async () => {
    authorized('deployment');
    if (state.environment !== target.environment) throw new Error('Environment identity mismatch.');
    report.identity = {
      organization: target.organization,
      project: target.project,
      environment: state.environment,
      host: 'synthetic://' + target.name,
      deploymentId: 'synthetic',
    };
    return 'Resolved the enrolled synthetic destination.';
  });
  for (const role of roles)
    await probe(report, role, async () => {
      if (!report.identity) throw new Error('Environment identity unresolved.');
      authorized(role);
      return 'Synthetic provider accepted the operation-specific credential.';
    });
  return report;
}
