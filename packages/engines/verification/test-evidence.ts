import { database } from '../../storage/database.ts';
type Assertion = { title?: string; fullName?: string; status?: string };
type Report = {
  success?: boolean;
  numFailedTests?: number;
  testResults?: { assertionResults?: Assertion[] }[];
};
export function matchVitest(criteria: string[], input: unknown) {
  const report = input as Report;
  if (!report?.success || report.numFailedTests !== 0)
    throw new Error('Vitest report does not represent a successful execution');
  const results = report.testResults?.flatMap((s) => s.assertionResults ?? []) ?? [];
  return criteria.map((criterionId) => {
    const test = results.find(
      (test) =>
        test.status === 'passed' &&
        (test.fullName || test.title || '').split(/[^\w-]+/).includes(criterionId),
    );
    if (!test) throw new Error('Missing executed Vitest result for ' + criterionId);
    return { criterionId, title: test.fullName || test.title!, status: 'passed' };
  });
}
export async function ingestVitest(
  run: string,
  moduleId: string,
  revision: string,
  head: string,
  input: unknown,
) {
  return database(async (client) => {
    const spec = await client.query(
      'SELECT criterion_id,lanes FROM lattice.criteria WHERE run_id=$1 AND module_id=$2 AND revision=$3',
      [run, moduleId, revision],
    );
    if (!spec.rowCount) throw new Error('Unknown specification for Vitest evidence');
    const matched = matchVitest(
      spec.rows.filter((row) => row.lanes.includes('vitest')).map((r) => r.criterion_id),
      input,
    );
    for (const m of matched)
      await client.query(
        "INSERT INTO lattice.check_evidence VALUES($1,$2,$3,$4,$5,'vitest',$6,$7) ON CONFLICT DO NOTHING",
        [run, moduleId, revision, m.criterionId, head, m.title, m.status],
      );
    return matched;
  });
}
export async function ingestBrowserChecks(
  run: string,
  moduleId: string,
  revision: string,
  head: string,
  titles: string[],
) {
  return database(async (client) => {
    const spec = await client.query<{ criterion_id: string; lanes: string[] }>(
      'SELECT criterion_id,lanes FROM lattice.criteria WHERE run_id=$1 AND module_id=$2 AND revision=$3',
      [run, moduleId, revision],
    );
    if (!spec.rowCount) throw new Error('Unknown specification for browser evidence');
    const matched = spec.rows.filter(({ lanes }) => lanes.includes('browser')).map(({ criterion_id: criterionId }) => {
      const title = titles.find((name) => name.split(/[^\w-]+/).includes(criterionId));
      if (!title) throw new Error('Missing executed browser result for ' + criterionId);
      return { criterionId, title };
    });
    for (const { criterionId, title } of matched)
      await client.query(
        "INSERT INTO lattice.check_evidence VALUES($1,$2,$3,$4,$5,'browser',$6,'passed') ON CONFLICT DO NOTHING",
        [run, moduleId, revision, criterionId, head, title],
      );
    return matched;
  });
}
export async function acceptanceReport(run: string, head: string, moduleId?: string) {
  return database(
    async (client) =>
      (
        await client.query(
          `SELECT c.module_id,c.revision,c.criterion_id,c.behavior,lane.required AS lane,
    coalesce(e.status,'pending') AS status,e.title FROM lattice.criteria c JOIN lattice.documents d
    ON d.run_id=c.run_id AND d.kind='module-spec' AND d.record_key=c.module_id AND d.body->>'revision'=c.revision
    CROSS JOIN LATERAL unnest(c.lanes) lane(required) LEFT JOIN lattice.check_evidence e
    ON (c.run_id,c.module_id,c.revision,c.criterion_id)=(e.run_id,e.module_id,e.revision,e.criterion_id) AND e.lane=lane.required AND e.head=$2
    WHERE c.run_id=$1 AND ($3::text IS NULL OR c.module_id=$3) ORDER BY c.module_id,c.criterion_id,lane.required`,
          [run, head, moduleId ?? null],
        )
      ).rows,
  );
}
