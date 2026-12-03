import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { DBOSClient } from '@dbos-inc/dbos-sdk';
import { createRun, syntheticInput } from '../../packages/orchestration/run.ts';
import { storeDocument } from '../../packages/orchestration/documents.ts';
import { approvedScope, scopePreview } from './approval.ts';
import { enrollTarget, syntheticTarget } from '../../packages/adapters/cms/targets.ts';
import { SyntheticCms } from '../../packages/adapters/cms/synthetic-cms.ts';
import { readCurrentLayout } from '../../packages/adapters/cms/registry.ts';

test(
  'A killed DBOS worker retains the original CMS instance UID after the provider commits and drops its reply',
  { skip: !process.env.LATTICE_TEST_DATABASE_URL, timeout: 150000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lattice-cms-recovery-'));
    const id = 'crash-' + randomUUID();
    const cli = fileURLToPath(new URL('../cli/lattice.ts', import.meta.url));
    const providers = new URL('../../packages/adapters/cms/providers.ts', import.meta.url).href;
    const delivery = new URL('../../packages/engines/delivery/synthetic-delivery.ts', import.meta.url).href;
    const mark = join(dir, 'accepted.json');
    const hook = join(dir, 'interrupt.mjs');
    const originalHome = process.env.LATTICE_HOME,
      originalDatabase = process.env.DBOS_SYSTEM_DATABASE_URL;
    process.env.LATTICE_HOME = dir;
    process.env.DBOS_SYSTEM_DATABASE_URL = process.env.LATTICE_TEST_DATABASE_URL!;
    const workers: ChildProcess[] = [];
    let client: DBOSClient | undefined;
    async function launch(interrupt: boolean) {
      const child = spawn(
        process.execPath,
        [...(interrupt ? ['--import', hook] : []), cli, 'run', 'worker'],
        {
          env: { ...process.env, LATTICE_WORKFLOW_VERSION: id, LATTICE_EXECUTOR_ID: id },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      workers.push(child);
      await new Promise<void>((resolve, reject) => {
        let diagnostics = '';
        child.stderr!.on('data', (data) => {
          diagnostics = (diagnostics + data.toString()).slice(-1000);
        });
        child.stdout!.on('data', (buf) => {
          if (buf.toString().includes('Lattice worker ready')) resolve();
        });
        child.once('error', reject);
        child.once('exit', (code) => reject(new Error('Worker stopped ' + code + ' ' + diagnostics)));
      });
      return child;
    }
    try {
      const run = await createRun(id, 'synthetic', { ...syntheticInput(), target: id });
      enrollTarget(syntheticTarget(id));
      await approvedScope(run, (await scopePreview(run)).digest);
      // A build fixture isolates the mutation/recovery boundary from the separately exercised review gate.
      const build = {
        runId: id,
        target: id,
        buildId: 'fixture-build',
        commit: 'fixture-commit',
        candidate: 'fixture-commit',
        helperRun: 'fixture-review',
        applicationDir: dir,
        storybookDir: dir,
      };
      await storeDocument(id, 'reviewed-build', 'reviewed-build.json', build);
      await writeFile(
        hook,
        [
          'import {writeFileSync} from "node:fs";',
          'import {builtinProviders} from ' + JSON.stringify(providers) + ';',
          'import {prepareSyntheticPage} from ' + JSON.stringify(delivery) + ';',
          'builtinProviders.provider("synthetic").prepare=(runId,target)=>prepareSyntheticPage(runId,target,{afterAccept(key,cms){',
          'if(!key.endsWith("/insert-first")) return;',
          'const receipt=cms.store.read("op/"+key);',
          'writeFileSync(' + JSON.stringify(mark) + ',JSON.stringify(receipt.result),{mode:0o600});',
          'process.kill(process.pid,"SIGKILL"); }});',
        ].join('\n'),
      );
      const worker = await launch(true);
      const died = once(worker, 'exit');
      client = await DBOSClient.create({
        systemDatabaseUrl: process.env.DBOS_SYSTEM_DATABASE_URL,
        applicationName: 'lattice-worker',
      });
      const handle = await client.enqueue(
        {
          workflowID: 'op-' + id,
          workflowName: 'lattice-operation',
          queueName: 'lattice-work',
          appVersion: id,
        },
        'arrange',
        id,
      );
      const [, signal] = await died;
      assert.equal(signal, 'SIGKILL');
      const accepted = JSON.parse(await readFile(mark, 'utf8'));
      const provider = new SyntheticCms(syntheticTarget(id));
      const prior = provider.snapshot().page.inventory;
      provider.close();
      assert.deepEqual(prior.slots.find((s) => s.id === 'left')!.order, [accepted.uid]);
      await launch(false);
      const result = (await handle.getResult()) as { buildId: string };
      assert.equal(result.buildId, build.buildId);
      const final = await readCurrentLayout(id, id);
      const order = final.slots.find((s) => s.id === 'left')!.order;
      assert.equal(order.length, 2);
      assert.equal(order[0], accepted.uid);
      assert.deepEqual(final.slots.find((s) => s.id === 'right')!.order, []);
      const instances = final.placements.filter((p) => order.includes(p.uid));
      assert.equal(new Set(instances.map((p) => p.datasourceId)).size, 2);
      assert.equal(new Set(instances.map((p) => JSON.stringify(p.parameters))).size, 2);
    } finally {
      for (const child of workers)
        if (child.exitCode === null && child.signalCode === null) {
          const end = once(child, 'exit');
          child.kill('SIGKILL');
          await end;
        }
      await client?.destroy();
      await rm(dir, { recursive: true, force: true });
      if (originalHome === undefined) delete process.env.LATTICE_HOME;
      else process.env.LATTICE_HOME = originalHome;
      if (originalDatabase === undefined) delete process.env.DBOS_SYSTEM_DATABASE_URL;
      else process.env.DBOS_SYSTEM_DATABASE_URL = originalDatabase;
    }
  },
);
