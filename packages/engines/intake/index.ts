import { lstat } from 'node:fs/promises';
import { folderArchive } from '../../adapters/sources/make-export.ts';
import { readMakeLink } from '../../adapters/sources/make-link.ts';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { privateDirectory, runDirectory, safeId } from '../../contracts/private.ts';
import { extractDocument } from '../../adapters/sources/documents.ts';
import { readFigma } from '../../adapters/sources/figma.ts';
import type { Artifact, Extraction } from './types.ts';
export type { Artifact } from './types.ts';

function digest(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex');
}
function directory(run: string) {
  return join(runDirectory(run), 'artifacts');
}
export async function listArtifacts(run: string): Promise<Artifact[]> {
  if (process.env.DBOS_SYSTEM_DATABASE_URL)
    return (await import('../../storage/artifacts.ts')).currentArtifacts(run);
  let ids;
  try {
    ids = await readdir(directory(run), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const artifacts: Artifact[] = [];
  for (const entry of ids.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    try {
      artifacts.push(JSON.parse(await readFile(join(directory(run), entry.name, 'current.json'), 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return artifacts;
}
export type ImportOptions = {
  text?: boolean;
  id?: string;
  label?: string;
  preview?: string;
  viewport?: string;
};
export async function importArtifact(
  run: string,
  input: string,
  options: ImportOptions = {},
): Promise<Artifact> {
  const preview = options.preview ? new URL(options.preview) : undefined;
  if (preview && (preview.protocol !== 'https:' || preview.username || preview.password))
    throw new Error('Expected an HTTPS preview link without embedded credentials.');
  const viewport = options.viewport;
  if (viewport && !['mobile', 'tablet', 'desktop'].includes(viewport))
    throw new Error('Expected a mobile, tablet or desktop sample viewport.');
  const isUrl = !options.text && /^https?:\/\//i.test(input);
  if (isUrl) {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new Error('Expected an HTTPS source without embedded credentials.');
  }
  const source = options.text ? 'pasted text' : isUrl ? input : resolve(input);
  const label =
    options.label || (options.text ? 'Meeting notes' : isUrl ? new URL(input).hostname : basename(input));
  const id = safeId(options.id ?? digest(options.text ? input : source).slice(0, 24));
  let bytes: Buffer | undefined;
  let extraction: Extraction;
  try {
    if (isUrl) {
      const url = new URL(input);
      if (['www.figma.com', 'figma.com'].includes(url.hostname)) {
        const result = url.pathname.startsWith('/make/') ? await readMakeLink(url) : await readFigma(url);
        bytes = result.bytes;
        extraction = result.extraction;
      } else {
        const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw new Error('Source returned HTTP ' + response.status);
        const chunks = [];
        let size = 0;
        for await (const part of response.body ?? []) {
          size += part.byteLength;
          if (size > 64 * 1024 * 1024) throw new Error('Remote source exceeds 64 MiB');
          chunks.push(part);
        }
        bytes = Buffer.concat(chunks);
        const ext = extname(url.pathname).toLowerCase();
        const isText = response.headers.get('content-type')?.startsWith('text/plain');
        extraction = await extractDocument(bytes, ext || (isText ? '.txt' : ''));
      }
    } else {
      const directory = !options.text && (await lstat(source)).isDirectory();
      bytes = options.text
        ? Buffer.from(input)
        : directory
          ? await folderArchive(source)
          : await readFile(source);
      extraction = await extractDocument(
        bytes,
        options.text ? '.txt' : directory ? '.zip' : extname(input).toLowerCase(),
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Source could not be read';
    extraction = { status: bytes ? 'partial' : 'unavailable', evidence: [], warnings: [message] };
  }
  const contentDigest = digest(bytes ?? JSON.stringify([source, extraction]));
  // Supplemental metadata only becomes citable alongside readable source.
  if (extraction.evidence.length) {
    if (viewport) extraction.evidence.push({ locator: 'sample:viewport', text: viewport });
    if (preview) extraction.evidence.push({ locator: 'sample:preview', text: preview.href });
  }
  // A revision identifies the citable evidence, not only the bytes another reader may interpret differently.
  const revision = digest(
    JSON.stringify([
      contentDigest,
      viewport ?? null,
      preview?.href ?? null,
      extraction.status,
      extraction.evidence.map((row) => [row.locator, row.text]),
    ]),
  );
  const sample = preview || viewport ? { contentDigest, viewport, preview: preview?.href } : undefined;
  if (process.env.DBOS_SYSTEM_DATABASE_URL) {
    const artifact: Artifact = {
      id,
      label,
      source,
      revision,
      ...extraction,
      ...(sample && { sample }),
      importedAt: new Date().toISOString(),
    };
    await (await import('../../storage/artifacts.ts')).storeArtifact(run, artifact, bytes);
    return artifact;
  }
  const dir = await privateDirectory(join(directory(run), id));
  const revisionDir = await privateDirectory(join(dir, 'revisions', revision));
  async function storeImmutable(name: string, data: Buffer | string) {
    const temp = join(revisionDir, randomUUID() + '.tmp');
    await writeFile(temp, data, { mode: 0o600 });
    // Rename atomically; concurrent imports of an identical digest carry identical original bytes.
    await rename(temp, join(revisionDir, name));
  }
  if (bytes) await storeImmutable('original', bytes);
  const artifact: Artifact = {
    id,
    label,
    source,
    revision,
    ...extraction,
    ...(sample && { sample }),
    importedAt: new Date().toISOString(),
    ...(bytes ? { original: join(revisionDir, 'original') } : {}),
  };
  const record = JSON.stringify(artifact);
  await storeImmutable('record.json', record);
  const temp = join(dir, randomUUID() + '.tmp');
  await writeFile(temp, record, { mode: 0o600 });
  await rename(temp, join(dir, 'current.json'));
  return artifact;
}
