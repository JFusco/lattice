import { once } from 'node:events';
import { createServer } from 'node:http';
import { realpath, readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

export async function storyBrowser(t) {
  const root = await realpath('storybook-static');
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const file = await realpath(resolve(root, '.' + path));
      if (!file.startsWith(root + sep)) throw Error('Unknown story resource');
      const mime = {
        '.html': 'text/html',
        '.mjs': 'text/javascript',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
      };
      res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
      res.end(await readFile(file));
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return {
    browser,
    url: (story) =>
      'http://127.0.0.1:' + server.address().port + '/iframe.html?id=' + story + '&viewMode=story',
  };
}
