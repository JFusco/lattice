import { chromium } from 'playwright';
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

/** Check evidenced design values in the built story canvas at its actual viewport. */
export async function checkStorybookDesign(origin: string, checks: StorybookDesignCheck[]) {
  if (!checks.length) throw new Error('Design verification needs at least one expectation');
  const storybook = new URL(origin);
  if (!storybook.pathname.endsWith('/')) storybook.pathname += '/';
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const check of checks) {
      const page = await browser.newPage({ viewport: check.viewport,
        reducedMotion: check.reducedMotion ? 'reduce' : 'no-preference' });
      const url = new URL('iframe.html', storybook);
      if (!Object.keys(check.css).length) throw new Error('Each design check needs a CSS expectation');
      url.search = new URLSearchParams({ id: check.story, viewMode: 'story' }).toString();
      try {
        const response = await page.goto(url.href, { timeout: 10_000 });
        if (!response?.ok()) throw new Error('Story did not load');
        const element = page.locator(check.selector);
        await element.waitFor({ timeout: 5_000 });
        if (check.state === 'hover') await element.hover({ timeout: 5_000 });
        if (check.state === 'focus') await element.focus({ timeout: 5_000 });
        await page.waitForFunction(({ selector, expected }) => {
          const node = document.querySelector(selector);
          return node && Object.entries(expected).every(([property, value]) =>
            getComputedStyle(node).getPropertyValue(property) === value,
          );
        }, { selector: check.selector, expected: check.css }, { timeout: 500 }).catch(() => {});
        const observed = await element.evaluate((node, properties) =>
          Object.fromEntries(properties.map((name) => [name, getComputedStyle(node).getPropertyValue(name)])),
        Object.keys(check.css));
        const passed = Object.entries(check.css).every(([name, value]) => observed[name] === value);
        results.push({ ...check, observed, status: passed ? 'passed' : 'failed' });
      } finally {
        await page.close();
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}

export async function checkBuiltStorybookDesign(directory: string, checks: StorybookDesignCheck[]) {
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
    return await checkStorybookDesign('http://127.0.0.1:' + address.port, checks);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
