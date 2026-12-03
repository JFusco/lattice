import React from 'react';
import type { ReactNode } from 'react';
import type { Slot } from './layout';
export function SlotFrame({ slot, children }: { slot: Slot; children: ReactNode }) {
  const direction = slot.axis === 'row' ? 'flex-col md:flex-row' : 'flex-col';
  return (
    <div
      data-slot={slot.id}
      data-axis={slot.axis}
      className={'flex min-w-0 gap-copy [&>[data-uid]]:min-w-0 [&>[data-uid]]:flex-1 ' + direction}
    >
      {children}
    </div>
  );
}
