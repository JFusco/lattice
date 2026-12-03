import { safeId } from '../../contracts/private.ts';
export const roles = ['authoring', 'publishing', 'edge', 'deployment'] as const;
export type AccessRole = (typeof roles)[number];
export const targetFields = [
  'organization',
  'project',
  'environment',
  'collection',
  'locale',
  'site',
  'route',
  'starterRepository',
  'starterRevision',
  'editingHost',
  'stagingHost',
  'pipeline',
] as const;
export type Target = Record<(typeof targetFields)[number], string> & {
  name: string;
  provider: 'sitecoreai' | 'synthetic';
  credentials: Record<AccessRole, string>;
};

export function syntheticTarget(name: string): Target {
  safeId(name);
  return {
    name,
    provider: 'synthetic',
    organization: 'synthetic',
    project: 'pilot',
    environment: name,
    collection: 'examples',
    locale: 'en',
    site: 'pilot',
    route: '/sample',
    starterRepository: 'synthetic',
    starterRevision: 'synthetic',
    editingHost: 'editor.example.invalid',
    stagingHost: 'staging.example.invalid',
    pipeline: 'synthetic',
    credentials: {
      authoring: 'fixture:1',
      publishing: 'fixture:1',
      edge: 'fixture:1',
      deployment: 'fixture:1',
    },
  };
}
