import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { privateDirectory, privateRoot } from '../../contracts/private.ts';
import pins from '../../../config/frontend-skills.json' with { type: 'json' };

function blobSha(bytes: Buffer) {
  return createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex');
}
export async function frontendSkills(install = false) {
  const entries = [];
  for (const skill of pins) {
    const root = join(privateRoot(), 'skills', skill.commit, skill.name);
    const files = Object.entries(skill.files) as [string, string][];
    for (const [name, hash] of files) {
      if (!install && name !== 'SKILL.md') continue;
      const path = join(root, name);
      let data = await readFile(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (data && blobSha(data) !== hash) throw new Error('Changed upstream skill file: ' + name);
      if (install && !data) {
        const response = await fetch(
          'https://raw.githubusercontent.com/' +
            skill.repo +
            '/' +
            skill.commit +
            '/skills/' +
            skill.name +
            '/' +
            name,
          { signal: AbortSignal.timeout(30000) },
        );
        if (!response.ok)
          throw new Error('Unable to retrieve ' + skill.name + '/' + name + ' (' + response.status + ')');
        data = Buffer.from(await response.arrayBuffer());
        if (blobSha(data) !== hash) throw new Error('Unexpected content from upstream skill: ' + name);
        await privateDirectory(dirname(path));
        const tmp = path + '.' + randomUUID();
        await writeFile(tmp, data, { mode: 0o600 });
        await rename(tmp, path);
      }
      if (name === 'SKILL.md')
        entries.push({
          name: skill.name,
          commit: skill.commit,
          source: skill.repo,
          path: data ? path : null,
          guidance: data?.toString() ?? 'Run lattice skills sync to install the pinned skill.',
        });
    }
  }
  return entries;
}
