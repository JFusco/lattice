import React from 'react';
import { Text } from '@sitecore-content-sdk/react';
import type { Field } from '@sitecore-content-sdk/react';

export interface NoteFields {
  heading: Field<string>;
  detail?: Field<string>;
}
export function FieldNote({ fields, theme = 'light' }: { fields: NoteFields; theme?: string }) {
  return (
    <article
      className={
        'rounded-md border border-rule p-panel ' +
        (theme === 'dark' ? 'bg-forest text-paper' : 'bg-paper text-ink')
      }
    >
      <Text tag="h2" field={fields.heading} className="font-serif text-title leading-tight" />
      {fields.detail && (
        <details className="mt-copy">
          <summary className="cursor-pointer font-medium underline underline-offset-4">Read note</summary>
          <Text tag="p" field={fields.detail} className="mt-copy max-w-prose" />
        </details>
      )}
    </article>
  );
}
