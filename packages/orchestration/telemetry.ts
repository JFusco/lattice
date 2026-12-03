import { database } from '../storage/database.ts';
import type { Profile } from '../contracts/agents/index.ts';

type Event = {
  configured?: Profile;
  effort?: string;
  id: string;
  phase: string;
  moduleId: string;
  attempt: number | string;
  status: string;
  durationMs?: number;
  runner?: string;
  model?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
};
export async function recordEvent(run: string, input: Event) {
  const { id, phase, moduleId, attempt, status, durationMs, runner, model, effort, configured, usage } = input;
  const body = {
    phase,
    moduleId,
    attempt,
    status,
    durationMs,
    runner,
    model,
    effort,
    configured,
    usage: usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens } : null,
  };
  await database((client) =>
    client.query('INSERT INTO lattice.events(run_id,event_id,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [
      run,
      id,
      body,
    ]),
  );
}
export async function telemetry(run: string) {
  return database(
    async (client) =>
      (
        await client.query(
          'SELECT event_id,recorded_at,body FROM lattice.events WHERE run_id=$1 ORDER BY recorded_at,event_id',
          [run],
        )
      ).rows,
  );
}
