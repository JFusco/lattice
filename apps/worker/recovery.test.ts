import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { DBOSClient } from '@dbos-inc/dbos-sdk';
import type { State } from '../../packages/orchestration/run.ts';

const url = process.env.LATTICE_TEST_DATABASE_URL;
const cli = fileURLToPath(new URL('../cli/lattice.ts', import.meta.url));
test(
  'Private PostgreSQL resumes the pending question across a killed worker, ignores a new application version and deduplicates a fresh chat reply',
  { skip: !url, timeout: 150000 },
  async () => {
    const id = 'check-' + randomUUID();
    const directory = await mkdtemp(join(tmpdir(), 'lattice-recovery-'));
    const env = {
      ...process.env,
      LATTICE_HOME: directory,
      DBOS_SYSTEM_DATABASE_URL: url,
      LATTICE_WORKFLOW_VERSION: id,
      LATTICE_QUESTION_TIMEOUT_SECONDS: '1',
    };
    const workers: ChildProcess[] = [];
    let client: DBOSClient | undefined;
    function startWorker(version: string) {
      const child = spawn(process.execPath, [cli, 'run', 'worker'], {
        env: { ...env, LATTICE_WORKFLOW_VERSION: version },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      workers.push(child);
      return new Promise<ChildProcess>((resolve, reject) => {
        let diagnostics = '';
        child.stderr!.on('data', (chunk) => {
          diagnostics = (diagnostics + chunk.toString()).slice(-1500);
        });
        child.once('error', reject);
        child.once('exit', (code) => reject(new Error('Worker exited: ' + code + ' ' + diagnostics)));
        child.stdout!.on('data', (data) => {
          if (data.toString().includes('Lattice worker ready')) resolve(child);
        });
      });
    }
    async function command(args: string[], body?: unknown) {
      const p = spawn(process.execPath, [cli, 'run', ...args], { env });
      const chunks: Buffer[] = [],
        errors: Buffer[] = [];
      p.stdout.on('data', (b) => chunks.push(b));
      p.stderr.on('data', (b) => errors.push(b));
      p.stdin.end(body ? JSON.stringify(body) : '');
      const [code] = await once(p, 'exit');
      assert.equal(code, 0, Buffer.concat(errors).toString());
      return JSON.parse(Buffer.concat(chunks).toString());
    }
    async function wait(
      module: string,
      predicate: (s: State) => boolean,
      workflow = 'lattice.' + id + '.' + module,
    ) {
      for (let n = 0; n < 140; n++) {
        const state = await client!.getEvent<State>(workflow, 'state', 0);
        if (state?.status === 'blocked') throw new Error(state.reason);
        if (state && predicate(state)) return state;
        await delay(250);
      }
      throw new Error('Timed out waiting for ' + module);
    }
    try {
      const first = await startWorker(id);
      client = await DBOSClient.create({ systemDatabaseUrl: url!, applicationName: 'lattice-worker' });
      await command(['start', '--synthetic', '--id', id]);
      const pending = await wait('feature', (s) => s.status === 'pending' && s.timeouts >= 1);
      assert.equal((await wait('summary', (s) => s.status === 'accepted')).decisions.length, 0);
      const consultations = pending.executions!.filter(e => e.stage.startsWith('consult-'));
      assert.deepEqual(consultations.map(e => [e.stage, e.configured.runner, e.configured.effort]), [
        ['consult-routine', 'codex', 'medium'], ['consult-complex', 'claude-code', 'high'],
      ]);
      assert.deepEqual(pending.pending!.questions.map(q => q.id), ['heading']);
      assert.match(pending.pending!.questions[0].prompt, /brief leaves the heading copy open/);
      const killed = once(first, 'exit');
      first.kill('SIGKILL');
      await killed;
      await rm(join(directory, 'runs', id, 'run.json'));
      await startWorker(id + '-next');
      const status = await command(['resume', id]);
      assert.equal(status.version, id);
      const feature = status.modules.find((m: State) => m.moduleId === 'feature');
      assert.equal(feature.pending.digest, pending.pending!.digest);
      await startWorker(id);
      const args = feature.pending.answerCommand.split(' ').slice(2);
      const answer = {
        version: 1,
        origin: 'synthetic-fixture',
        answers: [{ questionId: 'heading', response: 'Winter collection' }],
      };
      const receipt = await command(args, answer);
      assert.equal(receipt.accepted, true);
      assert.deepEqual(await command(args, answer), receipt);
      const complete = await wait('feature', (s) => s.status === 'accepted');
      assert.equal(complete.decisions.length, 1);
      assert.match(
        complete.outputs.find((o) => o.path === 'feature.spec.json')!.content,
        /Winter collection/,
      );
      assert.ok(complete.specification?.revision);
      const accepted = JSON.parse(complete.outputs.find(o => o.path === 'feature.spec.json')!.content);
      assert.equal(accepted.sections[0].id, accepted.requirements[0].sectionId);
      assert.equal(accepted.requirements[0].category, 'Rendering and display');
      const revised = await command(['revise', ...args.slice(1)], {
        version: 1,
        origin: 'synthetic-fixture',
        answers: [{ questionId: 'heading', response: 'Spring collection' }],
      });
      assert.equal(revised.generation, 1);
      const replacement = await wait(
        'feature',
        (s) => s.status === 'accepted',
        'lattice.' + id + '.feature.r1',
      );
      assert.match(
        replacement.outputs.find((o) => o.path === 'feature.spec.json')!.content,
        /Spring collection/,
      );
      assert.notEqual(replacement.specification!.revision, complete.specification!.revision);
      assert.equal(
        (await command(['resume', id])).modules.find((m: State) => m.moduleId === 'summary').generation,
        0,
      );
    } finally {
      for (const worker of workers)
        if (worker.exitCode === null && worker.signalCode === null) {
          const closed = once(worker, 'exit');
          worker.kill('SIGKILL');
          await closed;
        }
      await client?.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
