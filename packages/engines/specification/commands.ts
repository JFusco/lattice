import { readFile } from 'node:fs/promises';
import { specificationContext, validateSpecification } from './index.ts';
import { importVocabulary } from './vocabulary.ts';
export async function specCommands([action, run, path]: string[]) {
  if (!run) throw new Error('Expected a run identifier');
  if (action === 'catalog') {
    const { namingCatalog } = await import('./catalog.ts');
    console.log(JSON.stringify(namingCatalog, null, 2));
  } else if (action === 'map' && path)
    console.log(
      JSON.stringify(
        await (
          await import('./patterns.ts')
        ).mapComponent(run, path, await (await import('./index.ts')).currentInventory(run)),
        null,
        2,
      ),
    );
  else if (action === 'accessibility' && path)
    console.log(JSON.stringify(await (await import('./patterns.ts')).accessibilityGuidance(path), null, 2));
  else if (action === 'show' && path)
    console.log(JSON.stringify(await (await import('./store.ts')).readSpecification(run, path), null, 2));
  else if (action === 'context') console.log(JSON.stringify(await specificationContext(run), null, 2));
  else if (action === 'check' && path)
    console.log(
      JSON.stringify(await validateSpecification(run, JSON.parse(await readFile(path, 'utf8'))), null, 2),
    );
  else if (action === 'import-vocabulary' && path)
    console.log(JSON.stringify(await importVocabulary(run, path)));
  else
    throw new Error(
      'Usage: lattice spec context|catalog <run> | map <run> <term> | show <run> <module> | accessibility <run> <contract> | check <run> <file> | import-vocabulary <run> <authorized-checkout>',
    );
}
