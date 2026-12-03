import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { starterLock } from './starter-lock.ts';
const source = fileURLToPath(new URL('./templates/', import.meta.url));
const engine = fileURLToPath(new URL('../../engines/composition/index.ts', import.meta.url));
const repository = resolve(dirname(engine), '../../..');
function inside(root: string, path: string) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}
async function ensurePrivate(path: string) {
  if (!isAbsolute(path)) throw Error('A private absolute starter path is required');
  const canonicalParent = await realpath(dirname(path));
  if (inside(repository, resolve(canonicalParent, basename(path))))
    throw Error('Generate into a private starter outside the Lattice source tree');
  try {
    const target = await lstat(path);
    if (!target.isDirectory() || target.isSymbolicLink() || inside(repository, await realpath(path)))
      throw Error('Invalid private starter destination');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
export async function generateStorybookIntegration(starter: string, options: { bindingsImport: string }) {
  await ensurePrivate(starter);
  if (!/^\.\.?\/[a-zA-Z0-9._/-]+$/.test(options.bindingsImport))
    throw Error('Expected a relative import to reviewed template bindings');
  const stories = join(starter, 'stories');
  await mkdir(stories, { recursive: true, mode: 0o700 });
  if (!inside(await realpath(starter), await realpath(stories)))
    throw Error('Story directory leaves the starter');
  const out = join(await realpath(stories), 'lattice');
  if (!inside(await realpath(starter), resolve(out, options.bindingsImport)))
    throw Error('Bindings import leaves the starter');
  const temp = await mkdtemp(join(stories, '.lattice-'));
  try {
    await cp(join(source, 'review'), temp, { recursive: true });
    await cp(engine, join(temp, 'layout.ts'));
    const story = [
      "import React from 'react';",
      "import { ArrangeLayout as Canvas } from './ArrangeLayout';",
      'import * as bindings from ' + JSON.stringify(options.bindingsImport) + ';',
      "export default {title:'Templates/Two column'};",
      'export const ArrangeLayout = {name:"Arrange layout", render: () => <Canvas {...bindings}/>};',
    ].join('\n');
    await writeFile(join(temp, 'Template.stories.tsx'), story + '\n');
    await rename(temp, out);
    return out;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
export async function generateSyntheticStarter(
  starter: string,
  options: { breakpointRem?: number; carousel?: boolean } = {},
) {
  await ensurePrivate(starter);
  const temp = await mkdtemp(join(dirname(starter), '.lattice-starter-'));
  try {
    await cp(join(source, 'starter'), temp, { recursive: true });
    if (options.carousel) await cp(join(source, 'carousel'), temp, { recursive: true });
    await cp(engine, join(temp, 'components/page/layout.ts'));
    const fixture = await readFile(join(dirname(engine), 'fixtures/field-notes.ts'), 'utf8');
    await writeFile(
      join(temp, 'components/page/inventory.ts'),
      fixture.replace("from '../index.ts'", "from './layout'"),
    );
    if (options.breakpointRem !== undefined) {
      if (!Number.isFinite(options.breakpointRem) || options.breakpointRem <= 0)
        throw Error('Invalid template breakpoint');
      await writeFile(
        join(temp, 'styles/tokens/breakpoints.css'),
        '@theme { --breakpoint-md: ' + options.breakpointRem + 'rem; }\n',
      );
    }
    await generateStorybookIntegration(temp, { bindingsImport: '../../components/page/bindings' });
    const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
    const {
      react,
      'react-dom': reactDom,
      next,
      '@sitecore-content-sdk/react': sitecore,
      motion,
      'embla-carousel-react': embla,
      'embla-carousel-auto-scroll': autoScroll,
      ...devDependencies
    } = pkg.devDependencies;
    const dependencies: Record<string, string> = {
      react,
      'react-dom': reactDom,
      next,
      '@sitecore-content-sdk/react': sitecore,
    };
    if (options.carousel)
      Object.assign(dependencies, {
        motion,
        'embla-carousel-react': embla,
        'embla-carousel-auto-scroll': autoScroll,
      });
    const manifest = {
      name: 'lattice-private-starter',
      private: true,
      version: '0.0.0',
      packageManager: 'pnpm@10.33.0',
      scripts: {
        'test:browser': 'node --test tests/*.browser.mjs',
        'test:unit': 'vitest run components',
        build: 'next build --webpack',
        start: 'next start',
        'build-storybook': 'storybook build --disable-telemetry',
      },
      dependencies,
      devDependencies,
    };
    await writeFile(join(temp, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    const workspaceLock = await readFile(join(repository, 'pnpm-lock.yaml'), 'utf8');
    await writeFile(join(temp, 'pnpm-lock.yaml'), starterLock(workspaceLock, manifest));
    await writeFile(
      join(temp, '.gitignore'),
      'node_modules/\n.next/\nstorybook-static/\n*.tsbuildinfo\nnext-env.d.ts\n',
    );
    const existing = await readdir(starter).catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    if (existing.length) throw Error('The synthetic starter requires a new or empty directory');
    await rename(temp, starter);
    return starter;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
