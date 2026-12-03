import React from 'react';
import { documentationStyles } from './Specification';

type Binding = {
  type: string;
  basis: string;
  required: string;
  templateId?: string | null;
  fieldId?: string | null;
  renderingId?: string | null;
  nativeConfirmation?: string;
  liveValidator?: string;
  collection?: string;
  recommendation?: string;
  guidance?: string;
};
type Model = { placement: string; note?: string; fields: Readonly<Record<string, Binding>> };
const basis: Record<string, string> = {
  starter: 'Starter contract',
  'editorial-spec': 'Editorial specification',
  proposed: 'Proposed',
  'site-wide-shared': 'Shared site content',
};

export function ContentTypesView({ name, modelKey, model, maxima }: {
  name: string;
  modelKey: string;
  model: Model;
  maxima: Readonly<Record<string, number | null>>;
}) {
  const rows = Object.entries(model.fields);
  const renderingId = rows.find(([, field]) => field.basis !== 'proposed' && field.renderingId)?.[1].renderingId;
  return (
    <main className="lattice-docs">
      <style>{documentationStyles}</style>
      <header>
        <p className="doc-label">Content types &amp; CMS bindings</p>
        <h1>{name}</h1>
      </header>
      <section aria-labelledby="cms-content-type">
        <h2 id="cms-content-type">Content type</h2>
        <dl className="doc-card">
          <dt>Model</dt><dd><code>{modelKey}</code></dd>
          <dt>Placement</dt><dd><code>{model.placement}</code></dd>
          <dt>Native rendering</dt><dd>{renderingId ?? 'Pending confirmation'}</dd>
        </dl>
        {model.note && <p className="doc-meta doc-region">{model.note}</p>}
      </section>
      <section aria-labelledby="cms-field-bindings">
        <h2 id="cms-field-bindings">Field bindings</h2>
        <p className="doc-meta">Required status reflects the listed source. Character counts are advisory. Confirm validators, native IDs and placement rules in the target CMS.</p>
        {rows.some(([, field]) => field.type === 'Field<string>' && !field.fieldId) && (
          <p className="doc-meta">The SDK text field can represent single-line or multi-line content. Its storage type needs confirmation in the CMS.</p>
        )}
        <div className="doc-table" role="region" aria-label="Field bindings table" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Required status</th><th scope="col">Authoring guidance</th><th scope="col">Live validator</th><th scope="col">Native confirmation</th></tr></thead>
            <tbody>{rows.map(([key, field]) => {
              const max = field.recommendation ? maxima[field.recommendation] : undefined;
              const proposed = field.basis === 'proposed';
              return <tr key={key}>
                <th scope="row"><code>{field.collection ? field.collection + '.' : ''}{key}</code></th>
                <td>{field.type}</td>
                <td>{field.required}<div className="doc-meta">{basis[field.basis] ?? field.basis}</div></td>
                <td>{typeof max === 'number' && <p>Recommended maximum of {max} characters</p>}{max === null && <p>Preview the full value</p>}{field.guidance && <p>{field.guidance}</p>}{max === undefined && !field.guidance && '—'}</td>
                <td>{proposed ? 'Pending' : field.liveValidator ?? 'Pending'}</td>
                <td>{proposed ? 'Proposed field' : <>
                  {field.nativeConfirmation ?? 'Pending'}
                  {(field.templateId || field.fieldId) && <code>{[field.templateId, field.fieldId].filter(Boolean).join(' / ')}</code>}
                </>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
