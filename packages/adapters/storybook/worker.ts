import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  prepareReview,
  requireCurrentBuild,
  saveLayout,
  readLayout,
  selectLayout,
  listDrafts,
  readSelectedLayout,
} from './storage.ts';
import type { ReviewBuild } from './storage.ts';
import { initialDraft, validateLayout } from '../../engines/composition/index.ts';
import type { LayoutInventory } from '../../engines/composition/index.ts';
export { readSelectedLayout, getLayoutSelection, activateReviewedBuild } from './storage.ts';
export type { ReviewBuild, DraftReceipt, SavedLayout } from './storage.ts';

interface Options {
  directory: string;
  build: ReviewBuild;
  inventory: LayoutInventory;
  readInventory?: () => LayoutInventory | Promise<LayoutInventory>;
}
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};
function respond(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function payload(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 512 * 1024) throw Error('Draft is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export function createLayoutReviewServer({
  directory,
  build,
  inventory: baseline,
  readInventory,
}: Options) {
  const lifetime = 20 * 60 * 1000;
  const grants = new Map<string, number>();
  const sessions = new Map<string, number>();
  const prepared = prepareReview(directory, build, baseline);
  // A stale build is reported to clients and the command at startup via ready.
  void prepared.catch(() => {});
  const buildPath = '/builds/' + encodeURIComponent(build.buildId) + '/';
  const draftsPath = '/runs/' + encodeURIComponent(build.runId) + '/layout-drafts';
  function issue(map: Map<string, number>) {
    for (const [key, expires] of map) if (expires <= Date.now()) map.delete(key);
    const key = randomBytes(32).toString('base64url');
    map.set(key, Date.now() + lifetime);
    return key;
  }
  async function currentInventory() {
    const inventory = readInventory ? await readInventory() : baseline;
    validateLayout(inventory, initialDraft(baseline));
    return inventory;
  }
  const server = createServer(async (req, res) => {
    try {
      await prepared;
      await requireCurrentBuild(directory, build, baseline);
      const origin = 'http://' + req.headers.host;
      const url = new URL(req.url!, origin);
      const path = url.pathname;
      if (path.startsWith('/session/') && req.method === 'GET') {
        const key = path.slice('/session/'.length);
        const expires = grants.get(key) ?? 0;
        grants.delete(key);
        if (expires <= Date.now()) return respond(res, 403, { error: 'Session expired' });
        res.writeHead(303, {
          Location: buildPath + '?path=/story/templates-two-column--arrange-layout',
          'Set-Cookie':
            'lattice_review=' +
            issue(sessions) +
            '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
            lifetime / 1000,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        });
        return res.end();
      }
      const key = /(?:^|;\s*)lattice_review=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
      if (!key || (sessions.get(key) ?? 0) <= Date.now())
        return respond(res, 403, { error: 'Open the private worker session' });
      if (
        req.method === 'POST' &&
        (req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json')
      ) {
        return respond(res, 403, { error: 'A same-origin JSON request is required' });
      }
      if (req.method === 'GET' && path === '/layout-session') {
        return respond(res, 200, {
          inventory: await currentInventory(),
          runId: build.runId,
          buildId: build.buildId,
          id: 'layout-' + build.buildId,
          revisions: await listDrafts(directory, build),
        });
      }
      if (req.method === 'POST' && path === draftsPath) {
        const { draft, previousRevision } = await payload(req);
        return respond(
          res,
          201,
          (await saveLayout(directory, build, await currentInventory(), draft, previousRevision)).receipt,
        );
      }
      if (path.startsWith(draftsPath + '/')) {
        const [id, revision, action, extra] = path.slice(draftsPath.length + 1).split('/');
        if (!extra && req.method === 'GET' && !action)
          return respond(
            res,
            200,
            await readLayout(directory, build, await currentInventory(), id, Number(revision)),
          );
        if (!extra && req.method === 'POST' && action === 'select')
          return respond(
            res,
            200,
            await selectLayout(directory, build, await currentInventory(), id, Number(revision)),
          );
      }
      if (path.startsWith(buildPath) && req.method === 'GET') {
        const root = await realpath(build.storybookDir);
        const filename = decodeURIComponent(path.slice(buildPath.length)) || 'index.html';
        const file = await realpath(resolve(root, filename));
        if (!file.startsWith(root + sep) || !(await stat(file)).isFile())
          return respond(res, 404, { error: 'Unknown build resource' });
        res.writeHead(200, {
          'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'private, no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        return await pipeline(createReadStream(file), res);
      }
      respond(res, 404, { error: 'Unknown review route' });
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        return respond(res, 404, { error: 'Unknown review resource' });
      respond(res, 409, {
        error: error instanceof Error ? error.message : 'Cannot complete review operation',
      });
    }
  });
  return {
    server,
    ready: prepared,
    issueSession: () => issue(grants),
    loadSelected: async () => readSelectedLayout(directory, build, await currentInventory()),
  };
}
