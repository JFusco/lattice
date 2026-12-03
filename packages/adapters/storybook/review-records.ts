import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, link, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { safeId } from '../../contracts/private.ts';
import type { ReviewBuild } from './storage.ts';

export interface ReviewRecords {
  get<T>(key: string): Promise<T>;
  add(key: string, value: unknown): Promise<boolean>;
  replace(key: string, value: unknown): Promise<void>;
  revisions(): Promise<number[]>;
}
function isCode(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException)?.code === code;
}

/** A linked temporary file prevents other processes from observing or replacing half-written revisions. */
async function writeJson(path: string, data: unknown, replace: boolean) {
  const temp = path + '.' + randomUUID();
  const file = await open(temp, 'wx', 0o600);
  try {
    await file.writeFile(JSON.stringify(data));
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    if (replace) await rename(temp, path);
    else await link(temp, path);
    const dir = await open(join(path, '..'), 'r');
    try {
      await dir.sync();
    } finally {
      await dir.close();
    }
  } finally {
    await unlink(temp).catch((error) => {
      if (!isCode(error, 'ENOENT')) throw error;
    });
  }
}

async function readJson(path: string) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function reviewTransaction<T>(
  directory: string,
  build: ReviewBuild,
  work: (db: ReviewRecords) => Promise<T>,
): Promise<T> {
  const runId = safeId(build.runId);
  const buildId = safeId(build.buildId);
  const prefix = buildId + '/revision-';
  if (process.env.DBOS_SYSTEM_DATABASE_URL) {
    const { database } = await import('../../storage/database.ts');
    return database(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'layout-review/' + runId,
      ]);
      const kind = 'layout-review';
      return work({
        async get(key) {
          const result = await client.query(
            'SELECT body FROM lattice.documents WHERE run_id=$1 AND kind=$2 AND record_key=$3',
            [runId, kind, key],
          );
          if (!result.rowCount) throw Object.assign(Error('Unknown draft record'), { code: 'ENOENT' });
          return result.rows[0].body;
        },
        async add(key, value) {
          const result = await client.query(
            'INSERT INTO lattice.documents (run_id,kind,record_key,body) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING',
            [runId, kind, key, JSON.stringify(value)],
          );
          return result.rowCount === 1;
        },
        async replace(key, value) {
          await client.query(
            'INSERT INTO lattice.documents (run_id,kind,record_key,body) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (run_id,kind,record_key) DO UPDATE SET body=excluded.body',
            [runId, kind, key, JSON.stringify(value)],
          );
        },
        async revisions() {
          const result = await client.query(
            'SELECT record_key FROM lattice.documents WHERE run_id=$1 AND kind=$2 AND starts_with(record_key,$3)',
            [runId, kind, prefix],
          );
          return result.rows
            .map((row) => Number(row.record_key.slice(prefix.length)))
            .sort((a, b) => a - b);
        },
      });
    });
  }
  const folder = join(directory, 'layout-drafts', runId);
  await mkdir(join(folder, buildId), { recursive: true, mode: 0o700 });
  const file = (key: string) => join(folder, key + '.json');
  return work({
    get: (key) => readJson(file(key)),
    async add(key, value) {
      try {
        await writeJson(file(key), value, false);
        return true;
      } catch (error) {
        if (isCode(error, 'EEXIST')) return false;
        throw error;
      }
    },
    replace: (key, value) => writeJson(file(key), value, true),
    async revisions() {
      const files = await readdir(join(folder, buildId));
      return files
        .filter((name) => /^revision-[1-9][0-9]*\.json$/.test(name))
        .map((name) => Number(name.slice(9, -5)))
        .sort((a, b) => a - b);
    },
  });
}
