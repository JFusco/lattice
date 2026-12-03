import type { LayoutInventory, Placement, Slot } from '../index.ts';

const moduleId = 'field-note';
function note(uid: string, heading: string, detail: string, theme: string): Placement {
  return {
    uid,
    componentName: 'FieldNote',
    definitionId: moduleId,
    datasourceId: 'data-' + uid,
    parameters: { theme },
    binding: 'verified',
    remove: 'verified',
    fixed: false,
    fields: { heading: { value: heading }, detail: { value: detail } },
  };
}
function staticItem(id: string): Placement {
  return {
    uid: id,
    definitionId: id,
    datasourceId: 'site-' + id,
    parameters: {},
    binding: 'inherited',
    remove: 'denied',
    fixed: true,
  };
}
function slot(id: string, label: string, order: string[], kind: Slot['kind'] = 'body'): Slot {
  return {
    id,
    label,
    order,
    kind,
    parentUid: null,
    axis: id === 'left' ? 'row' : 'stack',
    insert: kind === 'body' ? 'verified' : 'denied',
    remove: kind === 'body' ? 'verified' : 'denied',
    allowedDefinitions: kind === 'body' ? [moduleId] : [],
    limit: 8,
  };
}
export const inventory: LayoutInventory = {
  pageTitle: 'Field notes',
  target: 'sample-sandbox',
  site: 'journal',
  pageId: 'field-notes',
  route: '/field-notes',
  language: 'en',
  version: '1',
  effectiveLayout: 'final',
  variant: 'default',
  templateRevision: 'template-1',
  baseRevision: 'layout-1',
  slots: [
    slot('header', 'Header', ['header'], 'header'),
    slot('left', 'Left', ['coast', 'ridge']),
    slot('right', 'Right', []),
    slot('footer', 'Footer', ['footer'], 'footer'),
  ],
  placements: [
    staticItem('header'),
    note('coast', 'Coastal path', 'The trail opens at low tide.', 'light'),
    note('ridge', 'Ridge walk', 'The ridge overlooks the eastern slope.', 'dark'),
    staticItem('footer'),
  ],
};
