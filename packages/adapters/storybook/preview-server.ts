import { once } from 'node:events';
import { createServer } from 'node:http';
import { streamStorybookFile } from './assets.ts';

export async function withStorybookServer<T>(directory: string, work: (origin: string) => Promise<T>) {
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
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Storybook preview did not bind');
    return await work('http://127.0.0.1:' + address.port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
