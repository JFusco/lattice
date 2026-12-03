import { database } from '../storage/database.ts';
import { isDeepStrictEqual } from 'node:util';

export async function readDocument<T>(run: string, kind: string, key: string): Promise<T | null> {
  if (!process.env.DBOS_SYSTEM_DATABASE_URL) return null;
  return database(
    async (client) =>
      (
        await client.query(
          'SELECT body FROM lattice.documents WHERE run_id=$1 AND kind=$2 AND record_key=$3',
          [run, kind, key],
        )
      ).rows[0]?.body ?? null,
  );
}
export async function storeDocument(run: string, kind: string, key: string, body: unknown, unique = false) {
  if (!process.env.DBOS_SYSTEM_DATABASE_URL) return;
  await database(async (client) => {
    const inserted = await client.query(
      'INSERT INTO lattice.documents VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING record_key',
      [run, kind, key, JSON.stringify(body)],
    );
    if (!inserted.rowCount) {
      const existing = await client.query(
        'SELECT body FROM lattice.documents WHERE run_id=$1 AND kind=$2 AND record_key=$3',
        [run, kind, key],
      );
      if (unique || !isDeepStrictEqual(existing.rows[0]?.body, JSON.parse(JSON.stringify(body))))
        throw new Error('Existing ' + kind + ' record has already been bound to ' + key);
    }
  });
}

export async function replaceDocument(run: string, kind: string, key: string, body: unknown) {
  await database(async (client) => {
    await client.query(
      'INSERT INTO lattice.documents VALUES($1,$2,$3,$4) ON CONFLICT (run_id,kind,record_key) DO UPDATE SET body=excluded.body',
      [run, kind, key, JSON.stringify(body)],
    );
  });
}
