import type { ImportOptions } from './index.ts';
import { importArtifact, listArtifacts } from './index.ts';
export async function artifactCommands([action, run, input, ...rest]: string[]) {
  if (!run)
    throw new Error(
      'Usage: lattice artifact list <run> | import <run> <path-or-url|--stdin> [--id ID] [--label LABEL] [--viewport mobile|tablet|desktop] [--preview HTTPS_URL]',
    );
  if (action === 'export-original' && input && rest.length === 2) {
    const { originalBytes } = await import('../../storage/artifacts.ts');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(rest[1], await originalBytes(run, input, rest[0]), { flag: 'wx', mode: 0o600 });
    return;
  }
  if (action === 'list') {
    console.log(JSON.stringify(await listArtifacts(run), null, 2));
    return;
  }
  if (action !== 'import' || !input) throw new Error('Expected an artifact path, URL or --stdin');
  const opts: ImportOptions = {};
  while (rest.length) {
    const arg = rest.shift(),
      value = rest.shift();
    const flags = { '--id': 'id', '--label': 'label', '--viewport': 'viewport', '--preview': 'preview' } as const;
    if (!value || !arg || !Object.hasOwn(flags, arg)) throw new Error('Invalid import option');
    opts[flags[arg as keyof typeof flags]] = value;
  }
  if (input === '--stdin') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    input = Buffer.concat(chunks).toString();
    opts.text = true;
  }
  console.log(JSON.stringify(await importArtifact(run, input, opts), null, 2));
}
