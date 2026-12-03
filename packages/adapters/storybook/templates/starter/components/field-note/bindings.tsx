import React from 'react';
import type { Field } from '@sitecore-content-sdk/react';
import type { Placement } from '../page/layout';
import { FieldNote } from './FieldNote';

function text(value: unknown): value is Field<string> {
  return value !== null && typeof value === 'object' && 'value' in value && typeof value.value === 'string';
}
export function noteName(placement: Placement) {
  return text(placement.fields?.heading) ? placement.fields.heading.value : placement.uid;
}
export function renderNote(placement: Placement) {
  const heading = placement.fields?.heading;
  if (!text(heading)) return <p>Heading unavailable for this placement.</p>;
  const detail = placement.fields?.detail;
  return (
    <FieldNote
      fields={{ heading, detail: text(detail) ? detail : undefined }}
      theme={placement.parameters.theme}
    />
  );
}
