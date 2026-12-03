import React from 'react';

export function WebPageData({ title, language }: { title?: string; language: string }) {
  const page = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    inLanguage: language,
    ...(title ? { name: title } : {}),
  };
  const json = JSON.stringify(page).replace(/</g, '\\u003c');
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
