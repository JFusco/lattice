import { chmodSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { privateRoot, safeId } from '../../contracts/private.ts';

import { builtinProviders } from './providers.ts';
import { commonFields, type Connection, type CmsRegistry } from './provider.ts';
import { isDeepStrictEqual } from 'node:util';

import type { Target } from './sitecore-target.ts';
export { syntheticTarget } from './sitecore-target.ts';
export type { Target, AccessRole } from './sitecore-target.ts';

function directory() {
  const path = join(privateRoot(), 'targets');
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return path;
}

export function validateTarget(value: unknown, registry: CmsRegistry = builtinProviders): Connection {
  return registry.validate(value);
}

export function enrollTarget(value: unknown, registry: CmsRegistry = builtinProviders) {
  const target = validateTarget(value, registry);
  const dir = directory();
  const file = join(dir, target.name + '.json');
  const temp = join(dir, '.' + randomUUID());
  writeFileSync(temp, JSON.stringify(target, null, 2), { flag: 'wx', mode: 0o600 });
  try {
    try {
      linkSync(temp, file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const existing = readTarget(target.name, registry);
      if (!isDeepStrictEqual(existing, target))
        throw new Error(
          'Connection already exists with different settings. Enroll a separate name for the new scope.',
        );
    }
  } finally {
    unlinkSync(temp);
  }
  chmodSync(file, 0o600);
  return {
    name: target.name,
    provider: target.provider,
    ...Object.fromEntries(
      registry.provider(target.provider).fields.map((field) => [field, Reflect.get(target, field)]),
    ),
    site: target.site,
    route: target.route,
  };
}

export function readTarget(name: string, registry: CmsRegistry = builtinProviders): Connection {
  safeId(name);
  const file = join(directory(), name + '.json');
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error('Unknown connection ' + name + '.');
  }
  const target = validateTarget(JSON.parse(raw), registry);
  if (target.name !== name) throw new Error('Connection name does not match its enrolled record.');
  return target;
}

export function targetScope(name: string, registry: CmsRegistry = builtinProviders): Record<string, string> {
  const target = readTarget(name, registry);
  return Object.fromEntries(
    ['name', 'provider', ...commonFields, ...registry.provider(target.provider).fields].map((key) => [
      key,
      Reflect.get(target, key),
    ]),
  );
}

export function readNativeTarget(name: string, provider: 'sitecoreai' | 'synthetic'): Target {
  const target = readTarget(name);
  if (target.provider !== provider) throw new Error('Connection requires the ' + provider + ' adapter.');
  return target as Target;
}
