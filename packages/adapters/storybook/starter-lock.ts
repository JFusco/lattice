import { parse, stringify } from 'yaml';

type Resolved = { specifier: string; version: string };
interface Snapshot {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}
interface WorkspaceLock {
  settings: Record<string, unknown>;
  lockfileVersion: string;
  importers: Record<string, { devDependencies: Record<string, Resolved> }>;
  packages: Record<string, unknown>;
  snapshots: Record<string, Snapshot>;
}

/** Keep the pinned resolutions reachable from the private starter, including platform optional packages. */
export function starterLock(
  text: string,
  manifest: { dependencies: Record<string, string>; devDependencies: Record<string, string> },
) {
  const lock = parse(text) as WorkspaceLock;
  const frozen = lock.importers['packages/adapters/storybook'].devDependencies;
  const snapshots: Record<string, Snapshot> = {};
  const packages: Record<string, unknown> = {};
  function include(name: string, version: string) {
    const resolved = name + '@' + version;
    const key = Object.hasOwn(lock.snapshots, resolved) ? resolved : version;
    if (Object.hasOwn(snapshots, key)) return;
    const snapshot = lock.snapshots[key];
    const packageKey = key.split('(')[0];
    if (!snapshot || !Object.hasOwn(lock.packages, packageKey))
      throw Error('Missing locked package ' + resolved);
    snapshots[key] = snapshot;
    packages[packageKey] = lock.packages[packageKey];
    for (const [child, ref] of Object.entries({
      ...snapshot.dependencies,
      ...snapshot.optionalDependencies,
    }))
      include(child, ref);
  }
  function select(deps: Record<string, string>) {
    return Object.fromEntries(
      Object.entries(deps).map(([name, version]) => {
        const resolution = frozen[name];
        if (resolution?.specifier !== version) throw Error('Refresh the workspace lock for ' + name);
        include(name, resolution.version);
        return [name, resolution];
      }),
    );
  }
  const importer = {
    dependencies: select(manifest.dependencies),
    devDependencies: select(manifest.devDependencies),
  };
  return stringify(
    {
      lockfileVersion: lock.lockfileVersion,
      settings: lock.settings,
      importers: { '.': importer },
      packages,
      snapshots,
    },
    { lineWidth: 0 },
  );
}
