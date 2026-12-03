import React from 'react';

type SpecificationData = {
  name: string;
  revision: string;
  mapping?: { decision: string; reason: string };
  fields: {
    name: string;
    type?: string;
    required?: boolean;
    source?: string;
    recommendedMaxCharacters?: number;
  }[];
  checks: string[];
  criteria: { id: string; behavior: string; verification: string[] }[];
};

const verificationNames: Record<string, string> = { vitest: 'Vitest', browser: 'Browser', cms: 'CMS' };

function SpecificationView({ data }: { data: SpecificationData }) {
  return (
    <main className="mx-auto grid max-w-3xl gap-8 p-6 text-base leading-relaxed sm:p-10">
      <header>
        <h1 className="text-3xl font-semibold">{data.name} specification</h1>
        <p className="mt-2 text-sm">
          Spec revision <code className="break-all">{data.revision}</code>
        </p>
      </header>
      <section aria-labelledby="functional-specification">
        <h2 id="functional-specification" className="mb-3 text-xl font-semibold">Functional specification</h2>
        {data.mapping && (
          <p><span className="capitalize">{data.mapping.decision}</span> · {data.mapping.reason}</p>
        )}
        {data.fields.length > 0 && (
          <>
            <h3 className="mt-4 font-semibold">CMS fields</h3>
            <p className="mt-1 text-sm">Confirm required fields in the live CMS. Character recommendations are authoring guidance.</p>
            <dl className="mt-3 grid gap-3">
              {data.fields.map((field, index) => (
                <div key={index} className="break-words">
                  <dt className="font-medium">{field.name}</dt>
                  <dd className="text-sm">
                    <span>{field.type ?? 'Type pending'}</span>
                    {' · '}
                    <span>{field.required === undefined ? 'Requirement pending' : field.required ? 'Required' : 'Optional'}</span>
                    {field.source && <span>{' · '}{field.source}</span>}
                  </dd>
                  {field.recommendedMaxCharacters !== undefined && (
                    <dd className="text-sm">
                      Recommended maximum of {field.recommendedMaxCharacters} characters
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          </>
        )}
        <h3 className="mt-4 font-semibold">Checks</h3>
        <ul className="ms-6 list-disc">
          {data.checks.map((check, index) => (
            <li key={index}>{check}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="acceptance-criteria">
        <h2 id="acceptance-criteria" className="mb-3 text-xl font-semibold">Acceptance criteria</h2>
        <dl className="grid gap-4">
          {data.criteria.map(({ id, behavior, verification }) => (
            <div key={id}>
              <dt className="font-semibold">{id}</dt>
              <dd>{behavior}</dd>
              <dd className="text-sm">Verify with {verification.map((method) => verificationNames[method]).join(', ')}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
