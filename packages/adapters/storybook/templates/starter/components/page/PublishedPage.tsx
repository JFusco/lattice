import React from 'react';
import { WebPageData } from './WebPageData';
import { PageFrame, SlotFrame, renderPlacement } from './bindings';
import { initialDraft, validateLayout } from './layout';
import type { LayoutInventory } from './layout';

export function PublishedPage({ inventory }: { inventory: LayoutInventory }) {
  const orders = validateLayout(inventory, initialDraft(inventory));
  function renderSlot(id: string): React.ReactNode {
    const slot = inventory.slots.find((s) => s.id === id);
    if (!slot) return null;
    return (
      <SlotFrame slot={slot}>
        {orders.get(id)!.map((uid) => {
          const item = inventory.placements.find((p) => p.uid === uid)!;
          return (
            <div
              key={uid}
              data-uid={uid}
              data-datasource={item.datasourceId}
              data-parameters={JSON.stringify(item.parameters)}
            >
              {renderPlacement(
                item,
                renderSlot,
                inventory.slots.filter((s) => s.parentUid === uid).map((s) => s.id),
              )}
            </div>
          );
        })}
      </SlotFrame>
    );
  }
  return (
    <>
      <WebPageData title={inventory.pageTitle} language={inventory.language} />
      <PageFrame title={inventory.pageTitle} renderSlot={renderSlot} />
    </>
  );
}
