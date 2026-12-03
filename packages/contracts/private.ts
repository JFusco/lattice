import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { mkdir } from 'node:fs/promises';

export function safeId(value: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value))
    throw new Error('Invalid record identifier');
  return value;
}

export function privateRoot(): string {
  const root = process.env.LATTICE_HOME || join(homedir(), '.lattice');
  if (!isAbsolute(root)) throw new Error('LATTICE_HOME must be absolute');
  return root;
}

export function runDirectory(id: string): string {
  return join(privateRoot(), 'runs', safeId(id));
}

export async function privateDirectory(path: string): Promise<string> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  return path;
}
