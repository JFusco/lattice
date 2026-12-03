import pg from 'pg';
import { readFile } from 'node:fs/promises';
let pool: pg.Pool | undefined;
let schemaReady: Promise<void> | undefined;

async function initialize(client: pg.PoolClient) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('lattice.schema.v1'))");
    await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
export async function database<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const url = process.env.DBOS_SYSTEM_DATABASE_URL;
  if (!url) throw new Error('Set DBOS_SYSTEM_DATABASE_URL to the private PostgreSQL database.');
  pool ??= new pg.Pool({ connectionString: url, allowExitOnIdle: true, max: 8 });
  const client = await pool.connect();
  try {
    await (schemaReady ??= initialize(client).catch((e) => {
      schemaReady = undefined;
      throw e;
    }));
    await client.query('BEGIN');
    try {
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  } finally {
    client.release();
  }
}
