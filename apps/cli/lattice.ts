#!/usr/bin/env node
const [domain, ...args] = process.argv.slice(2);
try {
  switch (domain) {
    case 'demo':
      await (await import('../../packages/adapters/storybook/demo.ts')).demoCommands(args);
      break;
    case 'starter': {
      const [action, directory, ...options] = args;
      if (!directory) throw new Error('Expected an absolute private starter path');
      const generator = await import('../../packages/adapters/storybook/generate.ts');
      if (action === 'create' && (options.length === 0 || (options.length === 1 && options[0] === '--carousel')))
        console.log(await generator.generateSyntheticStarter(directory, { carousel: options.includes('--carousel') }));
      else if (action === 'attach' && options.length === 1)
        console.log(await generator.generateStorybookIntegration(directory, { bindingsImport: options[0] }));
      else throw new Error('Usage: lattice starter create DIR [--carousel] | attach DIR RELATIVE_BINDINGS_IMPORT');
      break;
    }
    case 'skills':
      if (args[0] !== 'sync') throw new Error('Usage: lattice skills sync');
      console.log(
        JSON.stringify(
          (
            await (await import('../../packages/adapters/guidance/vercel-skills.ts')).frontendSkills(true)
          ).map(({ name, commit, path }) => ({ name, commit, path })),
          null,
          2,
        ),
      );
      break;
    case 'artifact':
      await (await import('../../packages/engines/intake/commands.ts')).artifactCommands(args);
      break;
    case 'spec':
      await (await import('../../packages/engines/specification/commands.ts')).specCommands(args);
      break;
    case 'target':
      await (await import('../../packages/adapters/cms/target-commands.ts')).targetCommands(args);
      break;
    case 'run':
      if (args[0] === 'telemetry' && args[1]) {
        console.log(
          JSON.stringify(
            await (await import('../../packages/orchestration/telemetry.ts')).telemetry(args[1]),
            null,
            2,
          ),
        );
        break;
      }
      if (args[0] === 'acceptance' && args[1] && args[2]) {
        console.log(
          JSON.stringify(
            await (
              await import('../../packages/engines/verification/test-evidence.ts')
            ).acceptanceReport(args[1], args[2], args[3]),
            null,
            2,
          ),
        );
        break;
      }
      await (await import('../worker/run-commands.ts')).runCommands(args);
      break;
    case undefined:
    case '--help':
    case '-h':
      console.log(
        [
          'lattice demo [--output DIR] [--carousel] [--serve]  Build and verify a synthetic site',
          'lattice starter create|attach         Generate a private starter or add the layout story',
          'lattice target providers|connect|test  Enroll and inspect a CMS',
          'lattice artifact import|list|export-original  Preserve and retrieve source evidence',
          'lattice spec context|catalog|show|map|check  Inspect requirements, names and component mappings',
          'lattice skills sync                   Install the pinned Next.js and Vercel guidance',
          'lattice run --help                    Coordinate workers and deliver reviewed builds',
          'lattice run telemetry ID              Inspect worker events',
          'lattice run acceptance ID COMMIT      Inspect criterion-specific evidence',
        ].join('\n'),
      );
      break;
    default:
      throw new Error('Unknown command. Run lattice --help.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Command failed');
  process.exitCode = 1;
}
export {};
