import { createHash } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { privateDirectory, runDirectory } from '../../contracts/private.ts';
import { randomUUID } from 'node:crypto';

const pin = 'e4692d16acbdcb3b5f11515efc044a975b1c5736d716aedc46c53f60aa5f77fb';
const filename = 'skills/migration-discovery/references/module-vocabulary-r02.md';
export async function importVocabulary(run: string, checkout: string) {
  const bytes = await readFile(join(checkout, filename));
  if (createHash('sha256').update(bytes).digest('hex') !== pin)
    throw new Error('Unrecognized module vocabulary revision');
  const dir = await privateDirectory(runDirectory(run));
  const path = join(dir, 'component-vocabulary.md'),
    temp = path + '.' + randomUUID();
  await writeFile(temp, bytes, { mode: 0o600 });
  await rename(temp, path);
  return { revision: pin, source: filename };
}
export async function privateVocabulary(run: string) {
  const path = join(runDirectory(run), 'component-vocabulary.md');
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  if (createHash('sha256').update(text).digest('hex') !== pin)
    throw new Error('Private component vocabulary changed');
  const rows: Record<string, string>[] = [];
  let headers: string[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) {
      headers = [];
      continue;
    }
    const cells = line
      .slice(1, line.lastIndexOf('|'))
      .split('|')
      .map((s) => s.trim());
    if (cells[0].startsWith('Source ')) {
      headers = cells;
      continue;
    }
    if (headers.length === cells.length && !/^[-:]+$/.test(cells[0]))
      rows.push(Object.fromEntries(headers.map((h, i) => [h, cells[i]])));
  }
  return { source: filename, revision: pin, rows };
}
