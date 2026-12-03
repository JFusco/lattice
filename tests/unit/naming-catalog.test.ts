import { expect, test } from 'vitest';
import { mapComponent } from '../../packages/engines/specification/patterns.ts';
import { authorities } from '../../packages/engines/specification/authority.ts';

test('AC-NAME-1 finds a native family through a shared alias and preserves ownership restrictions', async () => {
  const inventory = { templates: [], renderings: [
    { component: 'StatisticsCollection', id: 'native-statistics', templateIds: [], slots: ['main'] },
    { component: 'Globals', id: 'label-only', templateIds: [], slots: ['main'] },
  ] };
  const match = await mapComponent('catalog-check', 'Stats cards container', inventory);
  expect(match.candidates.map((item) => item.id)).toEqual(['native-statistics']);
  expect((await mapComponent('catalog-check', 'Globals', inventory)).candidates).toEqual([]);
  expect((await mapComponent('catalog-check', 'S-Curve')).catalogMatch.aliases.some((row) => row.mode === 'conditional')).toBe(true);
});
test('AC-NAME-3 shows both native options when a design alias also names an editorial family', async () => {
  const renderings = ['Alert', 'ContentCallout'].map((component) => ({
    component, id: component, templateIds: [], slots: ['main'],
  }));
  const match = await mapComponent('catalog-check', 'Callout', { templates: [], renderings });
  expect(match.candidates.map((item) => item.component)).toEqual(['Alert', 'ContentCallout']);
  expect(match.catalogMatch.families).toContain('Content callout');
});
test('AC-NAME-2 distinguishes a rendering name from evidence of its required behavior', async () => {
  const rendering = { component: 'LocationFinder', id: 'branches', templateIds: [], slots: ['main'] };
  const inspect = async (capabilities?: string[]) => (await mapComponent('catalog-check', 'Store locator', {
    templates: [], renderings: [{ ...rendering, capabilities }],
  })).capabilityChecks[0];
  expect((await inspect()).status).toBe('unverified');
  expect((await inspect(['location-query'])).missing).toEqual(['location-results']);
  expect((await inspect(['location-results', 'location-query'])).status).toBe('matched');
});
test('AC-RENDER-1 preserves provider-native operations and their limits', () => {
  const scope = authorities('sitecoreai');
  const image = scope.fieldRendering.find((item: {nativeToken:string}) => item.nativeToken === 'Image');
  expect(image.operations).toEqual(expect.arrayContaining([expect.objectContaining({
    rendererId: 'sitecore.content-sdk.Image', prohibitionCodes: expect.arrayContaining(['discard-field-metadata']),
  })]));
  expect(authorities('contentstack').renderingProfile).toBe('contentstack.cma.saas');
  expect(authorities('optimizely-saas').renderingProfile).toBe('optimizely-saas.sdk-3');
});
