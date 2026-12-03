import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { unzipSync, zipSync, strFromU8 } from 'fflate';
import type { Evidence, Extraction } from '../../engines/intake/types.ts';

const maxBytes = 50 * 1024 * 1024;
const source = /\.(?:tsx?|jsx?|css|scss|json|md|html)$/i;
const motion =
  /\b(?:animate|animation|transition|variants|keyframes|duration|stagger|spring|useScroll|useTransform|useReducedMotion|prefers-reduced-motion|embla|whileHover|whileTap|whileInView|whileFocus|whileDrag|exit|AnimatePresence|useSpring|useAnimate|useMotionValue|motion\.\w+)\b/i;
function allowed(name: string) {
  return !name
    .split('/')
    .some((p) => p.startsWith('.') || ['node_modules', 'dist', 'build', '__MACOSX'].includes(p));
}
export function isProjectSource(name: string) {
  return source.test(name) && allowed(name);
}
function validateName(name: string) {
  if (
    name.startsWith('/') ||
    name.includes('\\') ||
    /^[A-Za-z]:/.test(name) ||
    name.split('/').includes('..')
  )
    throw new Error('Invalid project archive path');
}
// Build a deterministic private snapshot of a designer's exported source directory.
export async function folderArchive(directory: string) {
  const files: Record<string, Uint8Array> = Object.create(null);
  let size = 0;
  async function visit(relative: string) {
    const entries = await readdir(join(directory, relative), { withFileTypes: true });
    // Code-unit order keeps the archive bytes independent of the worker locale.
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const name = posix.join(relative, entry.name);
      validateName(name);
      if (!allowed(name)) continue;
      if (entry.isSymbolicLink()) throw new Error('A linked file cannot be included in a design snapshot');
      if (entry.isDirectory()) {
        await visit(name);
        continue;
      }
      if (!entry.isFile()) continue;
      const path = join(directory, name);
      size += (await lstat(path)).size;
      if (size > maxBytes || Object.keys(files).length >= 4000)
        throw new Error('Design snapshot exceeds the intake limit');
      files[name] = await readFile(path);
    }
  }
  await visit('');
  return Buffer.from(zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) }));
}
export function readMakeArchive(bytes: Buffer, format: '.zip' | '.make'): Extraction {
  if (bytes.length > maxBytes) throw new Error('Design archive exceeds 50 MiB');
  if (bytes.length < 2 || bytes.readUInt16BE(0) !== 0x504b) {
    // Only an opaque native Make container is a legitimate reference; a damaged code ZIP is a read failure.
    if (format !== '.make') throw new Error('The code archive is not a readable ZIP file.');
    return {
      status: 'reference-only',
      evidence: [],
      warnings: [
        'This native Make snapshot has no exported project sources. Supply Download code ZIP or the shared Make link.',
      ],
    };
  }
  let total = 0,
    count = 0;
  const files = unzipSync(bytes, {
    filter: (entry) => {
      validateName(entry.name);
      if (++count > 4000) throw new Error('Too many project entries');
      if (!isProjectSource(entry.name)) return false;
      total += entry.originalSize;
      if (total > maxBytes || entry.originalSize > 2 * 1024 * 1024)
        throw new Error('Expanded design source exceeds the intake limit');
      return true;
    },
  });
  if (!Object.keys(files).some((name) => /\.(?:[jt]sx?|css|scss|html)$/i.test(name)))
    return {
      status: 'reference-only',
      evidence: [],
      warnings: ['No exported application source found. In Figma Make, open Files, choose File actions, then Download code.'],
    };
  const evidence: Evidence[] = [];
  for (const [name, data] of Object.entries(files)) {
    if (/(?:package-lock|pnpm-lock|yarn.lock)/.test(name)) continue;
    const lines = strFromU8(data).split(/\r?\n/);
    const selected = new Set<number>();
    lines.forEach((line, i) => {
      if (motion.test(line))
        for (let n = Math.max(0, i - 1); n <= Math.min(i + 2, lines.length - 1); n++) selected.add(n);
    });
    if (!selected.size) {
      if (/(?:App\.[tj]sx|README\.md|package\.json)$/i.test(name))
        lines.slice(0, 30).forEach((_, i) => selected.add(i));
      else {
        evidence.push({ locator: name, text: 'Exported source file (' + lines.length + ' lines).' });
        continue;
      }
    }
    for (const i of [...selected].sort((a, b) => a - b))
      if (lines[i].trim()) evidence.push({ locator: name + '#L' + (i + 1), text: lines[i].slice(0, 1500) });
  }
  return {
    status: evidence.length ? 'extracted' : 'reference-only',
    evidence,
    warnings: evidence.length
      ? [
          'Source describes intended behavior. A browser observation is required to verify the implemented motion.',
        ]
      : ['No supported project source in the archive.'],
  };
}
