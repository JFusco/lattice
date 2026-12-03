import { database } from '../storage/database.ts';
import { storeDocument } from './documents.ts';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { runDirectory, safeId } from '../contracts/private.ts';
import { writeImmutable, moduleWorkflowId } from './run.ts';
import type { Decision } from './run.ts';

export type Revision = {
  generation: number;
  commandId: string;
  decisions: Decision[];
  base?: string;
  questionDigest: string;
};
function folder(runId: string, moduleId: string) {
  return join(runDirectory(runId), 'decisions', safeId(moduleId));
}
export async function activeRevision(runId: string, moduleId: string): Promise<Revision | null> {
  if (process.env.DBOS_SYSTEM_DATABASE_URL) {
    const row = await database(
      async (c) =>
        (
          await c.query(
            "SELECT body FROM lattice.documents WHERE run_id=$1 AND kind='decision-revision' AND body->>'moduleId'=$2 ORDER BY (body->>'generation')::int DESC LIMIT 1",
            [runId, moduleId],
          )
        ).rows[0]?.body,
    );
    if (row) return row;
  }
  let files: string[];
  try {
    files = await readdir(folder(runId, moduleId));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  const num = Math.max(
    0,
    ...files.filter((name) => /^[1-9][0-9]*\.json$/.test(name)).map((name) => Number(name.slice(0, -5))),
  );
  return num ? JSON.parse(await readFile(join(folder(runId, moduleId), num + '.json'), 'utf8')) : null;
}
export function generationWorkflowId(runId: string, moduleId: string, revision: Revision | null) {
  const base = moduleWorkflowId(runId, moduleId);
  return revision ? base + '.r' + revision.generation : base;
}
export async function recordRevision(runId: string, moduleId: string, revision: Revision) {
  const directory = folder(runId, moduleId);
  await storeDocument(runId, 'decision-revision', moduleId + '-' + revision.generation, {
    ...revision,
    moduleId,
  });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeImmutable(join(directory, revision.generation + '.json'), revision);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    const existing = await activeRevision(runId, moduleId);
    if (existing?.commandId !== revision.commandId)
      throw new Error('Another revision superseded this decision');
  }
}
