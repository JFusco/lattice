import { glob } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const files = [];
for await (const file of glob(
  ['apps/**/*.test.ts', 'packages/**/*.test.ts', 'tests/integration/**/*.test.ts'],
  { exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/storybook-static/**'] },
))
  files.push(file);
if (!files.length) throw new Error('No tests found');
const result = spawnSync(process.execPath, ['--test', ...files.sort()], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
