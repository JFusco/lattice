import React from 'react';
import { NoteGallery } from '../../components/carousel/NoteGallery';
export const metadata = { title: 'Trail gallery' };
export default function Page() {
  return (
    <main>
      <h1 className="mx-auto max-w-page px-panel pt-panel font-serif text-display">Trail gallery</h1>
      <NoteGallery />
    </main>
  );
}
