import React from 'react';

type Source = { label?: string; url?: string; artifactId: string; revision: string; locator: string };
type Section = { id: string; heading: string; behavior: string; citations: number[] };
type Criterion = { id: string; behavior: string; sectionId?: string; verification: string[]; citations: number[] };
type DocumentData = {
  name: string;
  revision: string;
  overview?: string;
  sources: Source[];
  groups: { name: string; sections: Section[] }[];
  categories: { name: string; criteria: Criterion[] }[];
};
type Links = { specification: string; criteria: string; fields?: string };
const routeLabel: Record<string, string> = { vitest: 'unit', browser: 'e2e', cms: 'cms' };
const categoryLabel: Record<string, string> = {
  'CMS authoring': 'CMS Authoring', 'Rendering and display': 'Rendering & Display',
  Interactions: 'Interactions & Behavior', Accessibility: 'Accessibility',
  'Responsive behavior': 'Responsive Behavior', 'Empty states': 'Edge Cases & Empty States',
};
const styles = `
.lattice-docs.document {
  --doc-accent: #215e48; --doc-line: #d8e2dc; --doc-muted: #46574e;
  box-sizing: border-box; max-width: 62rem; min-height: 100vh; margin: auto;
  padding: clamp(1.25rem, 4vw, 3rem); color: #19271f; background: white;
  font: 1rem/1.6 system-ui,sans-serif; overflow-wrap: anywhere;
}
.document :is(h1,h2,h3,p,ul) { margin: 0; }
.document header { padding-bottom: 1.25rem; border-bottom: 1px solid var(--doc-line); }
.document h1 { font: 700 clamp(2rem,4vw,2.85rem)/1.13 system-ui,sans-serif; letter-spacing: -.025em; }
.document h2 { font-size: 1.35rem; margin-bottom: .5rem; }
.document h3 { font-size: 1.025rem; margin-bottom: .2rem; }
.document .doc-section { margin-top: 1.6rem; }
.document a { color: var(--doc-accent); text-underline-offset: .16em; }
.document :is(a,summary):focus-visible { outline: 2px solid var(--doc-accent); outline-offset: 3px; }
.document .doc-meta { color: var(--doc-muted); font-size: .88rem; }
.document summary { cursor: pointer; }
.document .doc-table { overflow-x: auto; }
.document table { border-collapse: collapse; text-align: start; width: 100%; }
.document :is(th,td) { text-align: start; padding: .6rem; vertical-align: top; border-bottom: 1px solid var(--doc-line); }
.document header { margin-bottom: 1.75rem; }
.document .doc-kicker { margin-bottom: .35rem; color: var(--doc-accent); font-weight: 650; }
.document .doc-meta { margin-top: .5rem; }
.document .doc-nav { display: flex; flex-wrap: wrap; gap: .5rem 1.3rem; margin-top: .9rem; }
.document .doc-section + .doc-section { border-top: 1px solid var(--doc-line); padding-top: 1.5rem; }
.document .doc-element { margin: 1rem 0; }
.document .doc-prose { max-width: 76ch; white-space: pre-line; }
.document .doc-source-mark { display: inline-block; margin-inline: .18em; font: 600 .75em/1.2 system-ui,sans-serif; vertical-align: super; }
.document .doc-criteria { margin: .5rem 0 0; padding-left: 1.35rem; }
.document .doc-criteria li { padding: .6rem 0; border-bottom: 1px solid var(--doc-line); }
.document .doc-route { font: 600 .82rem/1.35 ui-monospace,monospace; color: var(--doc-accent); margin-right: .45rem; }
.document .doc-id { font: 600 .87em/1.3 ui-monospace,monospace; }
.document .doc-sources ol { margin: .6rem 0; padding-left: 1.6rem; }
.document .doc-sources li { margin: .5rem 0; scroll-margin-top: 1rem; }
.document .doc-sources .doc-meta { margin: .1rem 0 0; }
.document details { font-size: inherit; }
`;

function Citations({ numbers }: { numbers: number[] }) {
  return <>{numbers.map(n => <a key={n} className="doc-source-mark" href={'#source-' + n} aria-label={'Source ' + n}>[{n}]</a>)}</>;
}

function StoryLink({ id, children }: { id: string; children: React.ReactNode }) {
  return <a target="_top" href={'./?path=/story/' + encodeURIComponent(id)}>{children}</a>;
}

export function ModuleDocument({ data, view, links, usedBy, moduleFields }: {
  data: DocumentData; view: 'specification' | 'criteria'; links: Links; usedBy?: string; moduleFields?: { name: string; id: string }[];
}) {
  const criteria = view === 'criteria';
  return <main className="lattice-docs document">
    <style>{styles}</style>
    <header>
      <p className="doc-kicker">{criteria ? 'Acceptance Criteria' : 'Functional Specification'}</p>
      <h1>{data.name}</h1>
      <details className="doc-meta"><summary>Document revision</summary><code>{data.revision}</code></details>
      <nav className="doc-nav" aria-label="Related module documents">
        {criteria ? <StoryLink id={links.specification}>Functional Specification</StoryLink> : <StoryLink id={links.criteria}>Acceptance Criteria</StoryLink>}
        {links.fields && <StoryLink id={links.fields}>Content Types &amp; CMS Bindings</StoryLink>}
      </nav>
    </header>
    {criteria ? <>
      <p className="doc-meta">Verification methods identify the evidence each criterion requires.</p>
      {data.categories.map(category => <section className="doc-section" key={category.name}>
        <h2>{categoryLabel[category.name] ?? category.name}</h2>
        <ul className="doc-criteria">{category.criteria.map(item => <li key={item.id} id={'criterion-' + item.id}>
          <span className="doc-route" aria-label={'Verify with ' + item.verification.join(', ')}>{item.verification.map(lane => '[' + (routeLabel[lane] ?? lane) + ']').join('')}</span>
          <strong className="doc-id">{item.id}</strong>{' — '}{item.behavior} <Citations numbers={item.citations} />
        </li>)}</ul>
      </section>)}
    </> : <>
      {data.overview && <section className="doc-section"><h2>Overview</h2><p className="doc-prose">{data.overview}</p></section>}
      {usedBy && <section className="doc-section"><h2>Used By</h2><p>{usedBy}</p></section>}
      {data.groups.map(group => <section className="doc-section" key={group.name}>
        <h2>{group.name}</h2>
        {group.sections.map((section, index) => <div key={section.id} className="doc-element">
          <h3>{group.name === 'Component elements' && (index + 1) + '. '}{section.heading}</h3>
          <p className="doc-prose">{section.behavior} <Citations numbers={section.citations} /></p>
        </div>)}
      </section>)}
    </>}
    {!criteria && moduleFields?.length ? <section className="doc-section">
      <h2>Module Content Types &amp; CMS Bindings</h2>
      <ul>{moduleFields.map(module => <li key={module.id}><StoryLink id={module.id}>{module.name}</StoryLink></li>)}</ul>
    </section> : null}
    <section className="doc-section doc-sources" aria-label="Document sources">
      <h2>Sources</h2>
      <ol>{data.sources.map((source, index) => <li key={index} id={'source-' + (index + 1)}>
        {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label || source.artifactId}</a> : <strong>{source.label || source.artifactId}</strong>}
        {' · '}{source.locator}
        <details className="doc-meta"><summary>Source revision</summary><code>{source.revision}</code></details>
      </li>)}</ol>
    </section>
  </main>;
}


type FieldDocumentation = { name: string; type?: string; required?: boolean; source?: string; recommendedMaxCharacters?: number };
export function DocumentFields({ name, fields, links }: { name: string; fields: FieldDocumentation[]; links: Links }) {
  return <main className="lattice-docs document">
    <style>{styles}</style>
    <header><p className="doc-kicker">Content Types &amp; CMS Bindings</p><h1>{name}</h1>
      <nav className="doc-nav" aria-label="Related module documents">
        <StoryLink id={links.specification}>Functional Specification</StoryLink>
        <StoryLink id={links.criteria}>Acceptance Criteria</StoryLink>
      </nav>
    </header>
    <section><h2>Editable Fields</h2>
      {fields.length ? <div className="doc-table" role="region" aria-label="Field bindings table" tabIndex={0}><table>
        <thead><tr>{['Field', 'Type', 'Required', 'Recommended characters', 'Source'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{fields.map(field => <tr key={field.name}><th scope="row">{field.name}</th>
          <td>{field.type ?? 'Pending'}</td><td>{field.required === undefined ? 'Pending' : field.required ? 'Yes' : 'No'}</td>
          <td>{field.recommendedMaxCharacters ?? '—'}</td><td>{field.source ?? 'Pending'}</td></tr>)}</tbody>
      </table></div> : <p>No editable fields are recorded in this specification.</p>}
    </section>
  </main>;
}
