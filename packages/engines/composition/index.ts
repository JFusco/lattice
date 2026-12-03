/** Shared by the canvas, worker and delivery. Destination indices are measured after removal. */
export type Permission = 'verified' | 'denied' | 'unknown';

export interface LayoutIdentity {
  target: string;
  site: string;
  pageId: string;
  route: string;
  language: string;
  version: string;
  effectiveLayout: string;
  variant: string;
  templateRevision: string;
  baseRevision: string;
}

export interface Slot {
  id: string;
  label: string;
  axis: 'row' | 'stack';
  parentUid: string | null;
  kind: 'body' | 'header' | 'footer' | 'navigation' | 'fixed';
  remove: Permission;
  insert: Permission;
  allowedDefinitions: string[];
  limit: number;
  order: string[];
}

export interface Placement {
  uid: string;
  definitionId: string;
  datasourceId: string;
  parameters: Record<string, string>;
  binding: 'verified' | 'unbound' | 'shared' | 'inherited';
  remove: Permission;
  fixed: boolean;
  componentName?: string;
  fields?: Record<string, unknown>;
}

export interface LayoutInventory extends LayoutIdentity {
  pageTitle?: string;
  slots: Slot[];
  placements: Placement[];
}

export interface Move {
  uid: string;
  fromSlotId: string;
  toSlotId: string;
  position: number;
}

export interface LayoutDraft extends LayoutIdentity {
  schemaVersion: 1;
  moves: Move[];
}

export const identityFields = [
  'target',
  'site',
  'pageId',
  'route',
  'language',
  'version',
  'effectiveLayout',
  'variant',
  'templateRevision',
  'baseRevision',
] as const;

export function initialDraft(inventory: LayoutInventory): LayoutDraft {
  const identity = Object.fromEntries(
    identityFields.map((field) => [field, inventory[field]]),
  ) as unknown as LayoutIdentity;
  return { ...identity, schemaVersion: 1, moves: [] };
}

function inspectInventory(inventory: LayoutInventory) {
  const slots = new Map(inventory.slots.map((slot) => [slot.id, slot]));
  const placements = new Map(inventory.placements.map((item) => [item.uid, item]));
  const orders = new Map(inventory.slots.map((slot) => [slot.id, [...slot.order]]));
  const containers = new Map<string, string>();
  if (slots.size !== inventory.slots.length || placements.size !== inventory.placements.length) {
    throw Error('Inventory contains duplicate slot or placement IDs');
  }
  for (const slot of slots.values()) {
    if (!slot.id || !Number.isSafeInteger(slot.limit) || slot.limit < slot.order.length) {
      throw Error('Invalid slot capacity at ' + slot.id);
    }
    if (slot.parentUid !== null && !placements.has(slot.parentUid))
      throw Error('Missing slot owner at ' + slot.id);
    for (const uid of slot.order) {
      if (containers.has(uid) || !placements.has(uid))
        throw Error('Duplicate or missing placement ' + uid + ' in ' + slot.id);
      containers.set(uid, slot.id);
    }
  }
  if (containers.size !== placements.size) throw Error('Inventory has an unplaced instance');
  function ancestors(slotId: string) {
    const chain: Slot[] = [];
    const visited = new Set<string>();
    let slot = slots.get(slotId);
    while (slot) {
      if (visited.has(slot.id)) throw Error('Placement cycle at ' + slot.id);
      visited.add(slot.id);
      chain.push(slot);
      slot = slot.parentUid === null ? undefined : slots.get(containers.get(slot.parentUid)!);
    }
    return chain;
  }
  for (const slot of slots.keys()) ancestors(slot);
  return { slots, placements, orders, containers, ancestors };
}

export function validateLayout(inventory: LayoutInventory, draft: LayoutDraft): Map<string, string[]> {
  if (!draft || draft.schemaVersion !== 1 || !Array.isArray(draft.moves))
    throw Error('Invalid layout draft');
  for (const field of identityFields) {
    if (typeof inventory[field] !== 'string' || !inventory[field] || inventory[field] !== draft[field]) {
      throw Error('Layout identity or revision changed: ' + field);
    }
  }
  const { slots, placements, orders, containers, ancestors } = inspectInventory(inventory);
  function lockedSlot(slotId: string) {
    return ancestors(slotId).some((slot) => {
      if (slot.kind !== 'body') return true;
      if (slot.parentUid === null) return false;
      const owner = placements.get(slot.parentUid)!;
      return owner.fixed !== false || owner.binding !== 'verified';
    });
  }
  for (const move of draft.moves) {
    const { uid, fromSlotId, toSlotId, position } = move;
    const item = placements.get(uid);
    const source = slots.get(fromSlotId);
    const destination = slots.get(toSlotId);
    if (!source || !destination || !item || containers.get(uid) !== fromSlotId) {
      throw Error('Placement changed or missing in ' + fromSlotId + ': ' + uid);
    }
    if (
      item.binding !== 'verified' ||
      !item.datasourceId ||
      !item.definitionId ||
      item.fixed !== false ||
      item.remove !== 'verified' ||
      source.remove !== 'verified' ||
      lockedSlot(source.id)
    ) {
      throw Error('Removal is unavailable in ' + source.id + ' for ' + uid);
    }
    if (
      destination.insert !== 'verified' ||
      lockedSlot(destination.id) ||
      !destination.allowedDefinitions.includes(item.definitionId)
    ) {
      throw Error('Insertion is unavailable in ' + destination.id + ' for ' + uid);
    }
    if (ancestors(destination.id).some((slot) => slot.parentUid === uid))
      throw Error('Placement cycle in ' + destination.id);
    for (const slot of slots.values()) {
      if (!ancestors(slot.id).some((parent) => parent.parentUid === uid)) continue;
      if (
        lockedSlot(slot.id) ||
        orders.get(slot.id)!.some((child) => {
          const placement = placements.get(child)!;
          return placement.fixed || placement.binding !== 'verified';
        })
      )
        throw Error('Moving this instance would move protected content in ' + slot.id);
    }
    const oldOrder = orders.get(source.id)!;
    oldOrder.splice(oldOrder.indexOf(uid), 1);
    const newOrder = orders.get(destination.id)!;
    if (
      !Number.isSafeInteger(position) ||
      position < 0 ||
      position > newOrder.length ||
      newOrder.length >= destination.limit
    ) {
      throw Error('Invalid position or capacity in ' + destination.id);
    }
    newOrder.splice(position, 0, uid);
    containers.set(uid, destination.id);
    for (const slot of [source, destination]) {
      const current = orders.get(slot.id)!;
      for (const [index, original] of slot.order.entries()) {
        // Shared and unbound siblings are protected like fixed ones: a neighbouring move must not shift them.
        const placement = placements.get(original)!;
        if ((placement.fixed || placement.binding !== 'verified') && current[index] !== original)
          throw Error('Fixed position in ' + slot.id + ' would change');
      }
    }
  }
  return orders;
}

export function movePlacement(
  inventory: LayoutInventory,
  draft: LayoutDraft,
  uid: string,
  toSlotId: string,
  position: number,
): LayoutDraft {
  const orders = validateLayout(inventory, draft);
  const source = [...orders].find(([, order]) => order.includes(uid));
  if (!source) throw Error('Unknown placement ' + uid);
  if (source[0] === toSlotId && source[1].indexOf(uid) === position) return draft;
  const next = { ...draft, moves: [...draft.moves, { uid, fromSlotId: source[0], toSlotId, position }] };
  validateLayout(inventory, next);
  return next;
}

export function availableMoves(inventory: LayoutInventory, draft: LayoutDraft, uid: string): Move[] {
  const orders = validateLayout(inventory, draft);
  const options: Move[] = [];
  for (const [slotId, order] of orders) {
    const length = order.includes(uid) ? order.length - 1 : order.length;
    for (let position = 0; position <= length; position++) {
      try {
        const next = movePlacement(inventory, draft, uid, slotId, position);
        if (next !== draft) options.push(next.moves.at(-1)!);
      } catch {
        // The server rechecks the same restrictions against its own inventory.
      }
    }
  }
  return options;
}
