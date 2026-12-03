import { CmsRegistry, type CmsProvider } from './provider.ts';
import { contentstack } from './contentstack.ts';
import { optimizelySaas } from './optimizely-saas.ts';
import { roles, syntheticTarget, type Target } from './sitecore-target.ts';
import { inspectSitecore } from './sitecore-inspection.ts';

const fields = ['organization', 'project', 'environment', 'collection'];
const sitecore: CmsProvider<Target> = {
  id: 'sitecoreai',
  label: 'SitecoreAI',
  fields,
  credentials: roles,
  validate(target) {
    for (const key of ['organization', 'project', 'environment', 'collection'] as const) {
      if (/[\\/]/.test(target[key]) || ['.', '..'].includes(target[key]))
        throw new Error('Invalid Sitecore ' + key + ' identifier.');
    }
  },
  inspect: inspectSitecore,
  register: async (name, grant) =>
    (await import('./sitecore-registration.ts')).registerSitecoreModule(name, grant),
  planRegistration: async (name, file) => (await import('./provisioner.ts')).planRegistration(name, file),
  checkRegistration: async (name, digest) =>
    (await import('./provisioner.ts')).checkRegistration(name, digest),
};
const synthetic: CmsProvider<Target> = {
  id: 'synthetic',
  label: 'Synthetic CMS',
  fields,
  credentials: roles,
  fixture: syntheticTarget,
  inspect: async (target, worker) =>
    (await import('./synthetic-inspection.ts')).inspectSynthetic(target, worker),
  assets: {
    lookup: async (target, source) =>
      (await import('./synthetic-assets.ts')).syntheticAssets.lookup(target, source),
    import: async (target, source, bytes) =>
      (await import('./synthetic-assets.ts')).syntheticAssets.import(target, source, bytes),
    read: async (target, id) => (await import('./synthetic-assets.ts')).syntheticAssets.read(target, id),
  },
  readLayout: async (runId, name) =>
    (await import('../../engines/delivery/synthetic-delivery.ts')).readSyntheticInventory(runId, name),
  prepare: async (runId, name) =>
    (await import('../../engines/delivery/synthetic-delivery.ts')).prepareSyntheticPage(runId, name),
  deliver: async (runId, name, options) => {
    if (!options.build.applicationDir)
      throw new Error(
        'Worker delivery requires a built staging application for independent DOM verification.',
      );
    return (await import('../../engines/delivery/synthetic-delivery.ts')).runSyntheticDelivery(
      runId,
      name,
      options,
    );
  },
};
export const builtinProviders = new CmsRegistry()
  .register(sitecore)
  .register(contentstack)
  .register(optimizelySaas)
  .register(synthetic);
