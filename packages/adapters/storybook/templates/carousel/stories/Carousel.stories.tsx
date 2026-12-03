import React from 'react';
import { NoteGallery } from '../components/carousel/NoteGallery';
export default { title: 'Components/Carousel' };
export const Manual = { render: () => <NoteGallery /> };
export const Automatic = { render: () => <NoteGallery autoScroll /> };
