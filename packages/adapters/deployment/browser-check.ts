import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { digest } from '../../contracts/agents/index.ts';
import { runDirectory } from '../../contracts/private.ts';
import { syntheticTarget, enrollTarget, readNativeTarget } from '../cms/targets.ts';
import { createLayoutReviewServer } from '../storybook/worker.ts';
import { prepareSyntheticPage, runSyntheticDelivery } from '../../engines/delivery/synthetic-delivery.ts';

export async function runBrowserDelivery({
  starter: root,
  runId,
  targetName,
  directory,
  commit = 'synthetic-build-check',
}: {
  starter: string;
  runId: string;
  targetName: string;
  directory: string;
  commit?: string;
}) {
  const starter = await realpath(root);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const target = readNativeTarget(targetName, 'synthetic');
  const inventory = await prepareSyntheticPage(runId, target.name);
  const storybookDir = join(starter, 'storybook-static');
  const applicationDir = join(starter, '.next');
  const nextId = await readFile(join(applicationDir, 'BUILD_ID'), 'utf8');
  const buildId = digest([
    commit,
    await readFile(join(starter, 'pnpm-lock.yaml'), 'utf8'),
    nextId,
    await readFile(join(storybookDir, 'index.json'), 'utf8'),
  ]);
  const build = { runId, target: target.name, commit, buildId, storybookDir, applicationDir };
  const editor = createLayoutReviewServer({ directory: runDirectory(runId), build, inventory });
  await editor.ready;
  editor.server.listen(0, '127.0.0.1');
  await once(editor.server, 'listening');
  try {
    const address = editor.server.address();
    if (!address || typeof address === 'string') throw Error('No editor address.');
    const origin = 'http://127.0.0.1:' + address.port;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(origin + '/session/' + editor.issueSession());
      const canvas = page.frameLocator('#storybook-preview-iframe');
      await canvas.getByRole('button', { name: 'Arrange layout', exact: true }).click();
      await canvas.getByRole('button', { name: 'Move First sample', exact: true }).click();
      await canvas.getByLabel('Destination').selectOption({ label: 'Right · position 1' });
      await canvas.getByRole('button', { name: 'Move here' }).click();
      await canvas.getByRole('button', { name: 'Save draft' }).click();
      await canvas.getByText('Saved · revision 1', { exact: false }).waitFor();
      await canvas.getByRole('button', { name: 'Select for delivery' }).click();
      await canvas.getByText(/Selected revision 1 for delivery/i).waitFor();
      await page.screenshot({ path: join(directory, 'selected-story.png') });
    } finally {
      await browser.close();
    }
    const receipt = await runSyntheticDelivery(runId, target.name, {
      build,
      editHeading: 'Heading edited after moving',
    });
    assert.equal(receipt.status, 'verified');
    assert.equal(receipt.verification.surface, 'reviewed-next-dom');
    assert.equal(receipt.selection.revision, 1);
    const first = inventory.slots.find((s) => s.id === 'left')!.order[0];
    assert.deepEqual(receipt.confirmation.page.inventory.slots.find((s) => s.id === 'right')!.order, [first]);
    await writeFile(
      join(directory, 'staging-receipt.json'),
      JSON.stringify({ ...receipt, provenance: 'synthetic-fixture', formalReview: 'not-run' }, null, 2),
      { mode: 0o600 },
    );
    return receipt;
  } finally {
    editor.server.closeAllConnections();
    await new Promise<void>((resolve) => editor.server.close(() => resolve()));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Pass the private starter with completed Next and Storybook builds.');
  const directory = await mkdtemp(join(tmpdir(), 'lattice-staging-proof-'));
  process.env.LATTICE_HOME = directory;
  enrollTarget(syntheticTarget('fixture'));
  const receipt = await runBrowserDelivery({
    starter: process.argv[2],
    runId: 'pilot',
    targetName: 'fixture',
    directory,
  });
  console.log(
    JSON.stringify(
      {
        surface: receipt.verification.surface,
        runDirectory: directory,
        selection: receipt.selection.revision,
        nextBuildId: receipt.verification.nextBuildId,
        formalReview: 'not exercised',
      },
      null,
      2,
    ),
  );
}
