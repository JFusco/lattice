import { database } from './database.ts';
import type { Artifact } from '../engines/intake/types.ts';
export async function storeArtifact(run: string, artifact: Artifact, bytes?: Buffer) {
  const { original, ...body } = artifact;
  return database(async (client) => {
    await client.query(
      'INSERT INTO lattice.artifact_versions VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [run, body.id, body.revision, body, bytes ?? null],
    );
    await client.query(
      "INSERT INTO lattice.documents VALUES($1,'artifact',$2,$3) ON CONFLICT(run_id,kind,record_key) DO UPDATE SET body=excluded.body",
      [run, body.id, { revision: body.revision }],
    );
  });
}
export async function currentArtifacts(run: string): Promise<Artifact[]> {
  return database(async (client) =>
    (
      await client.query(
        "SELECT a.body FROM lattice.artifact_versions a JOIN lattice.documents d ON d.kind='artifact' AND d.run_id=a.run_id AND d.record_key=a.artifact_id AND d.body->>'revision'=a.revision WHERE a.run_id=$1 ORDER BY a.artifact_id",
        [run],
      )
    ).rows.map((r) => r.body),
  );
}
export async function originalBytes(run: string, id: string, revision: string) {
  return database(async (client) => {
    const { rows } = await client.query(
      'SELECT original FROM lattice.artifact_versions WHERE run_id=$1 AND artifact_id=$2 AND revision=$3',
      [run, id, revision],
    );
    if (!rows[0]?.original) throw new Error('Artifact original unavailable');
    return rows[0].original as Buffer;
  });
}
