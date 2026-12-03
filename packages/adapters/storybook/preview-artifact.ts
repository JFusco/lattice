import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { digest } from '../../contracts/agents/index.ts';

export async function storybookFingerprint(directory: string) {
  const files: [string, string][] = [];
  async function visit(path: string) {
    const entries = await readdir(join(directory, path), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const name = join(path, entry.name);
      if (entry.isDirectory()) {
        await visit(name);
      } else if (entry.isFile()) {
        const hash = createHash('sha256');
        for await (const part of createReadStream(join(directory, name))) hash.update(part);
        files.push([name, hash.digest('hex')]);
      } else {
        throw new Error('Storybook preview contains an unsupported file: ' + name);
      }
    }
  }
  await visit('');
  return digest(files);
}
