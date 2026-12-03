import { createHash } from 'node:crypto';
import { database } from '../../storage/database.ts';
import type { ModuleSpec } from './model.ts';
export async function publishSpecification(
  run: string,
  moduleId: string,
  spec: ModuleSpec,
  revision = createHash('sha256').update(JSON.stringify(spec)).digest('hex'),
) {
  await database(async (client) => {
    await client.query(
      'INSERT INTO lattice.specifications(run_id,module_id,revision,body) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [run, moduleId, revision, spec],
    );
    for (const c of spec.requirements)
      await client.query('INSERT INTO lattice.criteria VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [
        run,
        moduleId,
        revision,
        c.id,
        c.behavior,
        JSON.stringify(c.evidence),
        c.verification ?? ['vitest'],
      ]);
    await client.query(
      "INSERT INTO lattice.documents VALUES($1,'module-spec',$2,$3) ON CONFLICT(run_id,kind,record_key) DO UPDATE SET body=excluded.body",
      [run, moduleId, { revision }],
    );
  });
  return { revision, moduleId, criteria: spec.requirements.map((c) => c.id) };
}
export async function readSpecification(run: string, moduleId: string, revision?: string) {
  return database(async (client) => {
    const { rows } = await client.query<{ revision: string; body: ModuleSpec; created_at: Date }>(
      `SELECT s.revision,s.body,s.created_at FROM lattice.specifications s
      JOIN lattice.documents d ON d.run_id=s.run_id AND d.kind='module-spec' AND d.record_key=s.module_id
      WHERE s.run_id=$1 AND s.module_id=$2 AND s.revision=coalesce($3,d.body->>'revision')`,
      [run, moduleId, revision ?? null],
    );
    if (!rows[0]) throw new Error('Specification revision not found');
    return rows[0];
  });
}
