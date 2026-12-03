import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { FieldNote } from './FieldNote';

test('AC-FIELDNOTE-1: an absent supporting note leaves the editable heading and omits its disclosure', () => {
  const html = renderToStaticMarkup(<FieldNote fields={{ heading: { value: 'Salt & stone' } }} />);
  expect(html).toMatch(/<h2[^>]*>Salt &amp; stone<\/h2>/);
  expect(html).not.toContain('<summary');
});
