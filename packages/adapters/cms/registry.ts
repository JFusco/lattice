import { readTarget } from './targets.ts';
import { builtinProviders } from './providers.ts';
import type { CmsRegistry, DeliveryOptions, RegistrationGrant } from './provider.ts';
export { targetScope } from './targets.ts';
export async function inspectConnection(
  name: string,
  environment: NodeJS.ProcessEnv = process.env,
  transport: typeof fetch = fetch,
  registry: CmsRegistry = builtinProviders,
) {
  const connection = readTarget(name, registry);
  return registry.provider(connection.provider).inspect(connection, { environment, transport });
}
export function connectionAdapter(name: string, registry: CmsRegistry = builtinProviders) {
  const connection = readTarget(name, registry);
  return { connection, provider: registry.provider(connection.provider) };
}
export async function preparePage(runId: string, name: string, registry: CmsRegistry = builtinProviders) {
  const { provider } = connectionAdapter(name, registry);
  if (!provider.prepare)
    throw new Error(provider.label + ' page composition has no qualified writer for ' + name + '.');
  return provider.prepare(runId, name);
}
export async function deliverPage(
  runId: string,
  name: string,
  options: DeliveryOptions,
  registry: CmsRegistry = builtinProviders,
) {
  const { provider } = connectionAdapter(name, registry);
  if (!provider.deliver)
    throw new Error(provider.label + ' layout and publication have no qualified writer for ' + name + '.');
  return provider.deliver(runId, name, options);
}
export async function checkConnectionRegistration(name: string, digest: string) {
  const { provider } = connectionAdapter(name);
  if (!provider.checkRegistration)
    throw new Error(provider.label + ' registration preflight is unavailable.');
  return provider.checkRegistration(name, digest);
}
export async function planConnectionRegistration(name: string, file: string) {
  const { provider } = connectionAdapter(name);
  if (!provider.planRegistration) throw new Error(provider.label + ' registration planning is unavailable.');
  return provider.planRegistration(name, file);
}

export async function registerConnectionModule(name: string, grant: RegistrationGrant) {
  const { provider } = connectionAdapter(name);
  if (!provider.register) throw new Error(provider.label + ' has no qualified module registration writer.');
  return provider.register(name, grant);
}

export async function readCurrentLayout(
  runId: string,
  name: string,
  registry: CmsRegistry = builtinProviders,
) {
  const { provider } = connectionAdapter(name, registry);
  if (!provider.readLayout) throw new Error(provider.label + ' has no qualified native layout reader.');
  return provider.readLayout(runId, name);
}
