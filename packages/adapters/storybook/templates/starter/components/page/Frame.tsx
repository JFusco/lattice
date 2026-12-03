import React from 'react';
import type { ReactNode } from 'react';

export function PageFrame({
  renderSlot,
  title,
}: {
  title?: string;
  renderSlot: (id: string) => ReactNode;
}) {
  return (
    <div className="mx-auto max-w-page px-gutter py-panel">
      <header>{renderSlot('header')}</header>
      <main>
        {title && <h1 className="my-panel font-serif text-display leading-tight">{title}</h1>}
        <div className="grid gap-panel md:grid-cols-2" data-columns>
          {['left', 'right'].map((id) => (
            <section key={id} aria-label={id + ' column'} className="min-w-0">
              {renderSlot(id)}
            </section>
          ))}
        </div>
        {renderSlot('related')}
      </main>
      <footer className="mt-panel border-t border-rule pt-copy">{renderSlot('footer')}</footer>
    </div>
  );
}
