import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { runDirectory } from '../../contracts/private.ts';
import { digest } from '../../contracts/agents/index.ts';
import type { ReviewBuild } from '../storybook/storage.ts';
import { displayInventory, type Snapshot } from '../cms/synthetic-cms.ts';

export type BuiltApplication = ReviewBuild & { applicationDir: string };
export type BrowserPage = {
  route: string;
  nextBuildId: string;
  status: number;
  slots: {
    id: string;
    placements: {
      uid: string;
      datasource: string;
      parameters: Record<string, string>;
      heading: string | null;
      visible: boolean;
    }[];
  }[];
};

/** Start an isolated instance of the reviewed Next build and read its DOM with Chromium. */
export async function inspectStaging(build: BuiltApplication, delivery: Snapshot): Promise<BrowserPage> {
  const directory = dirname(build.applicationDir);
  const nextBuildId = await readFile(join(build.applicationDir, 'BUILD_ID'), 'utf8');
  const fingerprint = digest([
    build.commit,
    await readFile(join(directory, 'pnpm-lock.yaml'), 'utf8'),
    nextBuildId,
    await readFile(join(build.storybookDir, 'index.json'), 'utf8'),
  ]);
  if (fingerprint !== build.buildId)
    throw new Error('Staging application and reviewed build identity differ.');
  const temporary = await mkdtemp(join(tmpdir(), 'lattice-render-'));
  try {
    const inventory = displayInventory(delivery);
    const content = join(temporary, 'route.json');
    await writeFile(content, JSON.stringify(inventory), { mode: 0o600 });
    const child = fork(new URL('./next-host.mjs', import.meta.url), [], {
      cwd: directory,
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: {
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        PATH: process.env.PATH,
        HOME: temporary,
        TMPDIR: temporary,
        LATTICE_SITE_CONTENT: content,
      },
    });
    try {
      const signal = AbortSignal.timeout(30000);
      const [message] = await Promise.race([
        once(child, 'message', { signal }),
        once(child, 'exit', { signal }).then(() => {
          throw new Error('Reviewed staging application failed to start.');
        }),
      ]);
      if (!message || !Number.isInteger(message.port))
        throw new Error('Reviewed staging application failed to bind its local port.');
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        const url = new URL('http://127.0.0.1:' + message.port);
        url.pathname = inventory.route;
        const response = await page.goto(url.href, { waitUntil: 'networkidle', timeout: 30000 });
        const slots = await page.locator('[data-slot]').evaluateAll((elements) =>
          elements.map((slot) => ({
            id: slot.getAttribute('data-slot')!,
            placements: [...slot.querySelectorAll(':scope > [data-uid]')].map((placement) => ({
              uid: placement.getAttribute('data-uid')!,
              datasource: placement.getAttribute('data-datasource')!,
              parameters: JSON.parse(placement.getAttribute('data-parameters')!),
              heading: placement.querySelector('h2')?.textContent ?? null,
              visible:
                placement.checkVisibility() &&
                placement.textContent!.trim().length > 0 &&
                placement.getBoundingClientRect().height > 0,
            })),
          })),
        );
        await page.screenshot({
          path: join(runDirectory(build.runId), 'staging-render.png'),
          fullPage: true,
        });
        return {
          route: new URL(page.url()).pathname,
          nextBuildId: nextBuildId.trim(),
          status: response?.status() ?? 0,
          slots,
        };
      } finally {
        await browser.close();
      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill('SIGKILL');
        await exited;
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
