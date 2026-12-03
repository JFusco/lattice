import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { digest } from '../../packages/contracts/agents/index.ts';
import { privateDirectory, runDirectory } from '../../packages/contracts/private.ts';
import { readDocument, storeDocument } from '../../packages/orchestration/documents.ts';
import { writeImmutable } from '../../packages/orchestration/run.ts';
import type { Run } from '../../packages/orchestration/run.ts';

export async function scopePreview(run: Run) {
  const { targetScope } = await import('../../packages/adapters/cms/targets.ts');
  const target = targetScope(run.target);
  if (run.starter && target.starterRevision !== run.starter.base && target.provider !== 'synthetic')
    throw new Error('Starter base differs from enrolled revision');
  const scope = {
    connection: target,
    modules: run.modules.map((m) => m.id),
    starterRevision: run.starter?.base ?? target.starterRevision,
    operations: [
      'create-site',
      'deploy-reviewed-starter',
      'register-module',
      'compose-page',
      'apply-selected-layout',
      'publish-to-staging',
    ],
    workflowVersion: run.version,
    ...(run.registration && { registration: run.registration }),
  };
  return { scope, digest: digest(scope) };
}
export async function approvedScope(run: Run, proposed?: string) {
  const current = await scopePreview(run);
  if (proposed !== undefined && current.digest !== proposed)
    throw new Error('Approval digest differs from current target or requested scope');
  const path = join(runDirectory(run.id), 'approved-' + current.digest + '.json');
  const registered = await readDocument<{ scope: unknown; digest: string; approvedAt: string }>(
    run.id,
    'approval',
    current.digest,
  );
  if (registered && registered.digest === current.digest && digest(registered.scope) === current.digest)
    return registered;
  if (proposed !== undefined) {
    await privateDirectory(runDirectory(run.id));
    const record = { ...current, approvedAt: new Date().toISOString() };
    try {
      await writeImmutable(path, record);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  try {
    const receipt = JSON.parse(await readFile(path, 'utf8'));
    if (receipt.digest !== current.digest || digest(receipt.scope) !== current.digest)
      throw new Error('Invalid approval receipt');
    await storeDocument(run.id, 'approval', current.digest, receipt);
    return receipt;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error('Review lattice run scope ' + run.id + ' and approve the shown digest before delivery');
  }
}
