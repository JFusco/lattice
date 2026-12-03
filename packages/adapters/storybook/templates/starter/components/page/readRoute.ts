import { cache } from 'react';
import { readFile } from 'node:fs/promises';
import { notFound } from 'next/navigation';
import type { LayoutInventory } from './layout';

export const readRoute = cache(async (route: string): Promise<LayoutInventory> => {
  const path = process.env.LATTICE_SITE_CONTENT;
  if (!path) notFound();
  const inventory: LayoutInventory = JSON.parse(await readFile(path, 'utf8'));
  if (inventory.route !== route) notFound();
  return inventory;
});
