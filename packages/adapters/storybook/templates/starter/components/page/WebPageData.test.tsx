import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test, expect } from 'vitest';
import { WebPageData } from './WebPageData';
test('AC-PAGE-3: structured data preserves the authored title and cannot close the script element', () => {
  const title = 'Guide </script> to the coast';
  const html = renderToStaticMarkup(<WebPageData title={title} language="fr" />);
  const json = html.match(/^<script[^>]*>([\s\S]*?)<\/script>$/)?.[1] ?? '';
  expect(json).not.toContain('<');
  expect(JSON.parse(json)).toEqual({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    inLanguage: 'fr',
  });
});
