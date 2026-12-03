import React from 'react';
import type { ReactNode } from 'react';
import type { Placement } from './layout';
import { noteName, renderNote } from '../field-note/bindings';
export { PageFrame } from './Frame';
export { SlotFrame } from './SlotFrame';
export { inventory } from './inventory';

const components = new Map([['FieldNote', { render: renderNote, name: noteName }]]);
export function placementName(item: Placement) {
  return components.get(item.componentName ?? '')?.name(item) ?? item.uid;
}
export function renderPlacement(
  item: Placement,
  renderSlot: (id: string) => ReactNode = () => null,
  childSlots: string[] = [],
) {
  if (item.definitionId === 'header')
    return (
      <>
        <p>Field journal</p>
        {childSlots.map((id) => (
          <React.Fragment key={id}>{renderSlot(id)}</React.Fragment>
        ))}
      </>
    );
  if (item.definitionId === 'footer') return <p>Editorial desk</p>;
  return (
    components.get(item.componentName ?? '')?.render(item) ?? (
      <p>Rendering unavailable for this placement.</p>
    )
  );
}
