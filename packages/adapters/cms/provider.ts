import type { LayoutInventory } from '../../engines/composition/index.ts';
import type { ReviewBuild } from '../storybook/storage.ts';
import { safeId } from '../../contracts/private.ts';

export const commonFields = [
  'site',
  'route',
  'locale',
  'starterRepository',
  'starterRevision',
  'editingHost',
  'stagingHost',
  'pipeline',
] as const;
export type Connection = Record<(typeof commonFields)[number], string> & {
  name: string;
  provider: string;
  credentials: Record<string, string>;
};
export type TargetCheck = { operation: string; status: 'passed' | 'blocked'; detail: string };
export type Inspection = {
  target: string;
  provider: string;
  identity: Record<string, string | null> | null;
  checks: TargetCheck[];
  capabilities: Record<string, string>;
};
export type WorkerAccess = { environment: NodeJS.ProcessEnv; transport: typeof fetch };
export type DeliveryOptions = { build: ReviewBuild & { applicationDir?: string }; editHeading?: string };
export type RegistrationGrant = {
  runId: string;
  moduleId: string;
  manifestDigest: string;
  planDigest: string;
  provisionerRevision: string;
  principal: string;
  approvalDigest: string;
};
export type DeliveryEvidence = { runId: string; targetName: string; status: 'open' | 'verified' };
export type AssetSource = {
  sourceId: string;
  revision: string;
  digest: string;
  locale: string;
  scope: string;
};
export type NativeAsset = AssetSource & {
  target: string;
  provider: string;
  nativeId: string;
  nativeRevision: string;
};
export interface AssetAccess {
  lookup(connection: Connection, source: AssetSource): Promise<NativeAsset | null>;
  import(connection: Connection, source: AssetSource, bytes: Uint8Array): Promise<NativeAsset>;
  read(connection: Connection, nativeId: string): Promise<NativeAsset | null>;
}

export interface CmsProvider<C extends Connection = Connection> {
  id: string;
  label: string;
  aliases?: string[];
  fields: readonly string[];
  credentials: readonly string[];
  validate?(connection: C): void;
  fixture?(name: string): C;
  inspect(connection: C, worker: WorkerAccess): Promise<Inspection>;
  prepare?(runId: string, name: string): Promise<LayoutInventory>;
  readLayout?(runId: string, name: string): Promise<LayoutInventory>;
  deliver?(runId: string, name: string, options: DeliveryOptions): Promise<DeliveryEvidence>;
  planRegistration?(name: string, file: string): Promise<unknown>;
  checkRegistration?(name: string, digest: string): Promise<unknown>;
  register?(name: string, grant: RegistrationGrant): Promise<unknown>;
  assets?: AssetAccess;
}

export class CmsRegistry {
  private providers = new Map<string, CmsProvider>();
  register<C extends Connection>(adapter: CmsProvider<C>) {
    const names = [adapter.id, ...(adapter.aliases ?? [])];
    if (new Set(names).size !== names.length || names.some((name) => this.providers.has(name)))
      throw new Error('Duplicate CMS provider registration.');
    // The registry validates this exact adapter's enrollment fields before dispatch.
    for (const name of names) this.providers.set(name, adapter as CmsProvider);
    return this;
  }
  list() {
    return [...new Set(this.providers.values())];
  }
  provider(id: string) {
    const provider = this.providers.get(id);
    if (!provider)
      throw new Error(
        'Unknown CMS provider ' +
          id +
          '. Choose ' +
          this.list()
            .map((p) => p.id)
            .join(', ') +
          '.',
      );
    return provider;
  }
  validate(value: unknown): Connection {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Expected a target enrollment object.');
    const raw = value as Record<string, unknown>;
    if (typeof raw.name !== 'string' || typeof raw.provider !== 'string')
      throw new Error('Expected a named CMS provider.');
    safeId(raw.name);
    const provider = this.provider(raw.provider);
    const fields = [...commonFields, ...provider.fields];
    if (Object.keys(raw).some((k) => !['name', 'provider', 'credentials', ...fields].includes(k)))
      throw new Error('Unknown property for ' + provider.label + ' enrollment.');
    for (const key of fields) {
      const field = raw[key];
      if (typeof field !== 'string' || !field.trim() || field.length > 1024 || /[\p{Cc}]/u.test(field))
        throw new Error('Missing or invalid enrollment field ' + key + '.');
    }
    const c = { ...raw, provider: provider.id } as Connection;
    if (/^[a-z]+:\/\//i.test(c.starterRepository)) {
      const url = new URL(c.starterRepository);
      if (url.username || url.password || url.search || url.hash)
        throw new Error('Starter repository URLs must be free of credentials and query parameters.');
    }
    if (!/^\/(?!\/)[^?#\\]*$/.test(c.route) || c.route.split('/').some((s) => s === '.' || s === '..'))
      throw new Error('Expected a site-local route.');
    for (const host of [c.editingHost, c.stagingHost])
      if (!/^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/i.test(host))
        throw new Error('Expected a hostname without credentials or a path.');
    if (
      !c.credentials ||
      typeof c.credentials !== 'object' ||
      Array.isArray(c.credentials) ||
      Object.keys(c.credentials).length !== provider.credentials.length
    )
      throw new Error('Expected operation-specific credential references for ' + provider.label + '.');
    for (const role of provider.credentials) {
      const ref = c.credentials[role];
      if (
        typeof ref !== 'string' ||
        !(
          /^env:[A-Z_][A-Z0-9_]*$/.test(ref) ||
          /^keychain:[a-zA-Z0-9_.-]+$/.test(ref) ||
          (provider.fixture && /^fixture:[1-9]\d*$/.test(ref))
        )
      )
        throw new Error('Use an env or keychain reference for ' + role + '.');
    }
    provider.validate?.(c);
    return c;
  }
}

export function inspectReport(c: Connection, capabilities: Record<string, string> = {}): Inspection {
  return { target: c.name, provider: c.provider, identity: null, checks: [], capabilities };
}
export async function probe(report: Inspection, operation: string, action: () => Promise<string>) {
  try {
    report.checks.push({ operation, status: 'passed', detail: await action() });
  } catch (error) {
    report.checks.push({
      operation,
      status: 'blocked',
      detail:
        report.target +
        ' ' +
        operation +
        ' — ' +
        (error instanceof Error ? error.message : 'Provider read unavailable.'),
    });
  }
}
