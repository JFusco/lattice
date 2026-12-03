import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
function catalog(pkg: string, expected: string, relative: string) {
  const manifest = require.resolve(pkg + '/package.json'),
    version = JSON.parse(readFileSync(manifest, 'utf8')).version;
  if (version !== expected) throw new Error('Unexpected ' + pkg + ' version ' + version);
  const content = readFileSync(join(dirname(manifest), relative));
  return {
    source: { pkg, version, relative, sha256: createHash('sha256').update(content).digest('hex') },
    data: JSON.parse(content.toString()),
  };
}
const profiles: Record<string, string> = {
  synthetic: 'sitecore-ai.authoring.current',
  sitecoreai: 'sitecore-ai.authoring.current',
  contentstack: 'contentstack.cma.saas',
  'optimizely-saas': 'optimizely-saas.cms-api-v1',
  'opti-saas': 'optimizely-saas.cms-api-v1',
};
export function authorities(provider = 'sitecoreai') {
  const profile = profiles[provider];
  if (!profile) throw new Error('Missing field vocabulary for ' + provider);
  const cms = catalog('cms-field-vocabulary', '1.8.1', 'catalog/profiles/' + profile + '.json');
  const renderProfiles: Record<string, string> = {
    synthetic: 'sitecore-ai.content-sdk2', sitecoreai: 'sitecore-ai.content-sdk2',
    contentstack: 'contentstack.cma.saas', 'optimizely-saas': 'optimizely-saas.sdk-3', 'opti-saas': 'optimizely-saas.sdk-3',
  };
  const renderingProfile = renderProfiles[provider];
  const rendering = renderingProfile === profile ? cms : catalog('cms-field-vocabulary', '1.8.1', 'catalog/profiles/' + renderingProfile + '.json');
  const ui = catalog('ui-design-brain', '1.18.9', 'skills/ui-design-brain/patterns-manifest.json');
  const ax = catalog('accessibility-standards', '1.0.0', 'dist/index.json');
  return {
    sources: [cms.source, ...(rendering === cms ? [] : [rendering.source]), ui.source, ax.source],
    renderingProfile,
    fieldRendering: rendering.data.fields.map((f: { nativeToken: string; renderingOperations: unknown[] }) =>
      ({ nativeToken: f.nativeToken, operations: f.renderingOperations })),
    cmsProfile: profile,
    cmsAuthoringFields: cms.data.fields.map((f: { canonicalId: string; nativeToken: string }) => ({
      id: f.canonicalId,
      nativeToken: f.nativeToken,
    })),
    patterns: ui.data,
    accessibilityContracts: ax.data.records.map((r: { id: string }) => r.id),
  };
}
