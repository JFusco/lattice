import React from 'react';
import { inventory, renderPlacement } from '../components/page/bindings';
export default { title: 'Modules/Field notes' };
export const Pair = {
  render: () => (
    <section className="grid gap-panel md:grid-cols-2">
      {inventory.placements
        .filter((item) => item.fields)
        .map((item) => (
          <div key={item.uid}>{renderPlacement(item)}</div>
        ))}
    </section>
  ),
};
