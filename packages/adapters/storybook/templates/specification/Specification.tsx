import React from 'react';

type SpecificationData = {
  name: string;
  revision: string;
  overview?: string;
  sections?: { id: string; heading: string; behavior: string }[];
  mapping?: { decision: string; reason: string };
  fields: {
    name: string;
    type?: string;
    required?: boolean;
    source?: string;
    recommendedMaxCharacters?: number;
  }[];
  checks: string[];
  criteria: { id: string; category?: string; behavior: string; verification: string[] }[];
};

const verificationNames: Record<string, string> = { vitest: 'Vitest', browser: 'Browser', cms: 'CMS' };

export const documentationStyles = `
.lattice-docs {
  --doc-ink: #1b2722; --doc-muted: #42564c; --doc-line: #dbe4df;
  --doc-accent: #1f6248; --doc-surface: #f0f5f2;
  box-sizing: border-box; max-width: 72rem; min-height: 100vh; margin: auto;
  padding: clamp(1.25rem, 4vw, 3rem); color: var(--doc-ink); background: #fff;
  font: 1rem/1.6 system-ui, sans-serif; overflow-wrap: anywhere;
}
.lattice-docs :is(h1,h2,h3,p,dl,dd,ul) { margin: 0; }
.lattice-docs header { padding-bottom: 1.25rem; border-bottom: 1px solid var(--doc-line); margin-bottom: 1.75rem; }
.lattice-docs header h1 { font-size: clamp(1.8rem,4vw,2.7rem); line-height: 1.15; letter-spacing: -.025em; font-weight: 700; }
.lattice-docs section + section { margin-top: 2rem; }
.lattice-docs h2 { font-size: 1.35rem; font-weight: 700; margin-bottom: .6rem; }
.lattice-docs h3 { font-weight: 700; margin-top: 1rem; }
.lattice-docs .doc-grid { display: grid; gap: .75rem; margin-top: .75rem; }
.lattice-docs .doc-card { border: 1px solid var(--doc-line); border-radius: .6rem; padding: .95rem 1.1rem; }
.lattice-docs .doc-label { font-size: .76rem; color: var(--doc-accent); font-weight: 700; }
.lattice-docs .doc-meta { color: var(--doc-muted); font-size: .875rem; }
.lattice-docs .doc-card :is(dt,.doc-label) { font-weight: 650; }
.lattice-docs .doc-card :is(dd,p) { max-inline-size: 80ch; }
.lattice-docs .doc-card :is(dd,p) + :is(dd,p) { margin-top: .35rem; }
.lattice-docs .doc-checks { list-style: none; padding: 0; }
.lattice-docs .doc-meta + .doc-meta { margin-top: .25rem; }
.lattice-docs a { color: var(--doc-accent); text-decoration: underline; text-underline-offset: .16em; }
.lattice-docs details { margin-top: .75rem; color: var(--doc-muted); font-size: .875rem; }
.lattice-docs summary { cursor: pointer; }
.lattice-docs table { border-collapse: collapse; text-align: left; width: 100%; }
.lattice-docs :is(th,td) { border-bottom: 1px solid var(--doc-line); padding: .6rem .65rem; vertical-align: top; }
.lattice-docs thead { background: var(--doc-surface); }
.lattice-docs .doc-table { overflow-x: auto; margin-top: .85rem; }
.lattice-docs .doc-region { margin-top: .9rem; }
.lattice-docs a:focus-visible, .lattice-docs summary:focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 3px; }
`;

function parseCheck(check: string) {
  const prefix = /^(?:\[[^\]]+\])+/.exec(check)?.[0] ?? '';
  return {
    labels: [...prefix.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]),
    text: check.slice(prefix.length).trimStart(),
  };
}

export function SpecificationView({ data, parentStory }: { data: SpecificationData; parentStory?: string }) {
  return (
    <main className="lattice-docs">
      <style>{documentationStyles}</style>
      <header>
        <p className="doc-label">{parentStory ? 'Module specification' : 'Specification'}</p>
        <h1>{data.name} specification</h1>
        <details><summary>Spec revision</summary><code>{data.revision}</code></details>
      </header>
      <section aria-labelledby="functional-specification">
        <h2 id="functional-specification">Functional specification</h2>
        {data.overview && <p>{data.overview}</p>}
        {data.sections?.map(section => <div key={section.id}><h3>{section.heading}</h3><p>{section.behavior}</p></div>)}
        {data.mapping && <p><span>{data.mapping.decision}</span> · {data.mapping.reason}</p>}
        {data.fields.length > 0 && (
          <>
            <h3>CMS fields</h3>
            <p className="doc-meta">Confirm required fields in the live CMS. Character recommendations are authoring guidance.</p>
            <dl className="doc-grid">
              {data.fields.map((field, index) => (
                <div key={index} className="doc-card">
                  <dt>{field.name}</dt>
                  <dd className="doc-meta">
                    <span>{field.type ?? 'Type pending'}</span>
                    {' · '}
                    <span>{field.required === undefined ? 'Requirement pending' : field.required ? 'Required' : 'Optional'}</span>
                    {field.source && <span>{' · '}{field.source}</span>}
                  </dd>
                  {field.recommendedMaxCharacters !== undefined && (
                    <dd className="doc-meta">Recommended maximum of {field.recommendedMaxCharacters} characters</dd>
                  )}
                </div>
              ))}
            </dl>
          </>
        )}
        {!data.sections?.length && <>
        <h3>Checks</h3>
        <ul className="doc-grid doc-checks">
          {data.checks.map((check, index) => {
            const { labels, text } = parseCheck(check);
            return <li key={index} className="doc-card">
              {labels.length > 0 && <p className="doc-label">{labels.join(' · ')}</p>}
              <p>{text}</p>
            </li>;
          })}
        </ul>
        </>}
      </section>
      <section aria-labelledby="acceptance-criteria">
        <h2 id="acceptance-criteria">Acceptance criteria</h2>
        {Array.from(new Set(data.criteria.map(c => c.category))).map(category => <div key={category ?? 'shared'}>
        {category && <h3>{category}</h3>}
        <dl className="doc-grid">
          {data.criteria.filter(c => c.category === category).map(({ id, behavior, verification }) => (
            <div id={id} key={id} className="doc-card">
              <dt>{id}</dt>
              <dd>{behavior}</dd>
              {parentStory && <dd><a href={'?id=' + parentStory + '&viewMode=story#' + encodeURIComponent(id)}>View criterion in template specification</a></dd>}
              <dd className="doc-meta">Verify with {verification.map((method) => verificationNames[method] ?? method).join(', ')}</dd>
            </div>
          ))}
        </dl>
        </div>)}
      </section>
    </main>
  );
}
