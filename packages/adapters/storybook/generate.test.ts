import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { generateSyntheticStarter } from './generate.ts';

test('the static starter omits the optional carousel island, its route and library resolutions', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'lattice-generator-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const site = await generateSyntheticStarter(join(root, 'site'));
  const manifest = JSON.parse(await readFile(join(site, 'package.json'), 'utf8'));
  const lock = parse(await readFile(join(site, 'pnpm-lock.yaml'), 'utf8'));
  for (const name of ['embla-carousel-react', 'embla-carousel-auto-scroll', 'motion']) {
    assert.equal(name in manifest.dependencies, false);
    assert.equal(name in manifest.devDependencies, false);
    assert.equal(
      Object.keys(lock.snapshots).some((key) => key.startsWith(name + '@')),
      false,
    );
  }
  await assert.rejects(stat(join(site, 'app/gallery/page.tsx')), { code: 'ENOENT' });
});
