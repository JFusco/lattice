import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { CONFIG_ERROR, STORY_ERRORED, STORY_FINISHED, STORY_MISSING, STORY_THREW_EXCEPTION } from 'storybook/internal/core-events';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { Evidence } from '../../contracts/agents/index.ts';
import { streamStorybookFile } from './assets.ts';

export type StorybookDesignCheck = {
  story: string;
  viewport: { width: number; height: number };
  source: Evidence;
  selector: string;
  state?: 'hover' | 'focus';
  reducedMotion?: boolean;
  css: Record<string, string>;
};

type StoryRenderCheck = { id: string; binding: boolean };

type RenderWindow = Window & { latticeStoryRender?: { error?: string } };
type StoryFinished = { storyId: string; status: string };

async function openStory(page: Page, storybook: URL, story: string) {
  const url = new URL('iframe.html', storybook);
  url.search = new URLSearchParams({ id: story, viewMode: 'story' }).toString();
  await page.addInitScript(({ story, finished, failures }) => {
    // Subscribe before the preview installs its channel so even a synchronous render is observed.
    let channel: { on: (event: string, listener: (data: StoryFinished) => void) => void } | undefined;
    const preview: RenderWindow = window;
    Object.defineProperty(window, '__STORYBOOK_ADDONS_CHANNEL__', {
      configurable: true,
      get: () => channel,
      set(next: typeof channel) {
        channel = next;
        next?.on(finished, ({ storyId, status }) => {
          if (storyId === story && !preview.latticeStoryRender?.error)
            preview.latticeStoryRender = status === 'success' ? {} : { error: 'Storybook reported a render failure' };
        });
        for (const failure of failures)
          next?.on(failure, () => { preview.latticeStoryRender = { error: 'Storybook reported ' + failure }; });
      },
    });
  }, { story, finished: STORY_FINISHED, failures: [CONFIG_ERROR, STORY_ERRORED, STORY_MISSING, STORY_THREW_EXCEPTION] });
  const response = await page.goto(url.href, { timeout: 10_000 });
  if (!response?.ok()) throw new Error('Story did not load');
  const completion = await page.waitForFunction(
    () => (window as RenderWindow).latticeStoryRender, undefined, { timeout: 10_000 },
  );
  const { error } = await completion.jsonValue() as NonNullable<RenderWindow['latticeStoryRender']>;
  if (error) throw new Error(error);
}

/** Check evidenced design values in the built story canvas at its actual viewport. */
export async function checkStorybookDesign(origin: string, checks: StorybookDesignCheck[], renderChecks: readonly StoryRenderCheck[] = []) {
  if (!checks.length && !renderChecks.length) throw new Error('Storybook verification needs at least one expectation');
  const storybook = new URL(origin);
  if (!storybook.pathname.endsWith('/')) storybook.pathname += '/';
  const browser = await chromium.launch();
  try {
    for (const { id, binding } of renderChecks) {
      const page = await browser.newPage();
      try {
        await openStory(page, storybook, id);
        if (binding) await page.getByRole('region', { name: 'Field bindings table', exact: true }).waitFor({ timeout: 5_000 });
      } catch (cause) {
        throw new Error('Storybook ' + (binding ? 'binding story' : 'story') + ' failed: ' + id, { cause });
      } finally {
        await page.close();
      }
    }
    const results = [];
    for (const check of checks) {
      if (!Object.keys(check.css).length) throw new Error('Each design check needs a CSS expectation');
      const page = await browser.newPage({ viewport: check.viewport,
        reducedMotion: check.reducedMotion ? 'reduce' : 'no-preference' });
      page.setDefaultTimeout(5_000);
      try {
        await openStory(page, storybook, check.story);
        const element = page.locator(check.selector);
        await element.waitFor();
        if (check.state === 'hover') await element.hover();
        if (check.state === 'focus') await element.focus();
        await page.waitForFunction(({ selector, expected, state }) => {
          const node = document.querySelector(selector);
          if (!node || (state && !node.matches(':' + state))) return false;
          const style = getComputedStyle(node);
          return Object.entries(expected).every(([property, value]) => style.getPropertyValue(property) === value);
        }, { selector: check.selector, expected: check.css, state: check.state }, { timeout: 500 }).catch(() => {});
        const { observed, active } = await element.evaluate((node, { properties, state }) => {
          const style = getComputedStyle(node);
          return {
            observed: Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)])),
            active: !state || node.matches(':' + state),
          };
        }, { properties: Object.keys(check.css), state: check.state });
        const passed = active && Object.entries(check.css).every(([name, value]) => observed[name] === value);
        results.push({ ...check, observed, status: passed ? 'passed' as const : 'failed' as const,
          ...(!active && { error: 'Element did not enter ' + check.state + ' state' }) });
      } catch (error) {
        results.push({ ...check, observed: {}, status: 'failed' as const, error: String(error) });
      } finally {
        await page.close();
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}

export async function checkBuiltStorybookDesign(directory: string, checks: StorybookDesignCheck[], renderChecks?: readonly StoryRenderCheck[]) {
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url!, 'http://127.0.0.1').pathname;
      if (!await streamStorybookFile(directory, decodeURIComponent(path.slice(1)), res))
        res.writeHead(404).end();
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Storybook design preview did not bind');
    return await checkStorybookDesign('http://127.0.0.1:' + address.port, checks, renderChecks);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
