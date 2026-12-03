import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const directory = process.cwd();
const require = createRequire(join(directory, 'package.json'));
const next = require('next');
const app = next({ dev: false, dir: directory, hostname: '127.0.0.1' });
await app.prepare();
const server = createServer(app.getRequestHandler());
server.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
process.on('disconnect', () => process.exit());
