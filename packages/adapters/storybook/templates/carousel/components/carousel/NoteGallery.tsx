import React from 'react';
import { Carousel } from './Carousel';
import { inventory } from '../page/inventory';
import { renderNote } from '../field-note/bindings';

export function NoteGallery({ autoScroll = false }: { autoScroll?: boolean }) {
  const slides = inventory.placements
    .filter((item) => item.componentName === 'FieldNote')
    .map((item) => ({ id: item.uid, content: renderNote(item) }));
  return <Carousel label="Notes from the trail" slides={slides} autoScroll={autoScroll} />;
}
