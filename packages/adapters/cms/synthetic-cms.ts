import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { privateRoot } from '../../contracts/private.ts';
import {
  validateLayout,
  type LayoutDraft,
  type LayoutInventory,
  type Placement,
  type Slot,
} from '../../engines/composition/index.ts';
import type { Target } from './targets.ts';
import { RecordStore } from './record-store.ts';

export interface Definition {
  templateId: string;
  renderingId: string;
  headingField: { id: string; templateId: string };
  manifest: string;
}
export interface Datasource {
  id: string;
  templateId: string;
  locale: string;
  heading: string;
  revision: string;
}
export interface Page {
  siteId: string;
  inventory: LayoutInventory;
  revision: string;
  title: string;
}
export interface Snapshot {
  page: Page;
  datasources: Datasource[];
}
export interface PublishReceipt {
  jobId: string;
  pageRevision: string;
  datasourceRevisions: Record<string, string>;
}
export interface PlacementIntent {
  definitionId: string;
  datasourceId: string;
  parameters: Record<string, string>;
  slot: string;
  position: number;
}
export interface Operation<T> {
  intent: unknown;
  status: 'applied' | 'unknown';
  result: T;
}
interface Site {
  id: string;
  name: string;
  owner: string;
}
export type AcceptedHook = (operation: string, cms: SyntheticCms) => void;
const clone = <T>(value: T): T => structuredClone(value);

export function checkDefinition(definition: Definition) {
  if (
    !definition.renderingId ||
    !definition.templateId ||
    !definition.headingField.id ||
    definition.headingField.templateId !== definition.templateId
  )
    throw new Error('Heading field does not belong to the registered datasource template.');
}

export function displayInventory(snapshot: Snapshot): LayoutInventory {
  const inventory = structuredClone(snapshot.page.inventory);
  inventory.pageTitle = snapshot.page.title;
  for (const placement of inventory.placements) {
    if (placement.fixed) continue;
    const source = snapshot.datasources.find((item) => item.id === placement.datasourceId);
    if (!source) throw new Error('Native placement is missing its bound datasource.');
    placement.fields = { heading: { value: source.heading } };
  }
  return inventory;
}

export function revisionSet(snapshot: Snapshot) {
  return {
    pageRevision: snapshot.page.revision,
    datasourceRevisions: Object.fromEntries(snapshot.datasources.map((item) => [item.id, item.revision])),
  };
}

export class SyntheticCms {
  target: Target;
  store: RecordStore;
  constructor(target: Target) {
    if (target.provider !== 'synthetic')
      throw new Error('Synthetic provider cannot operate on a Sitecore connection.');
    this.target = target;
    this.store = new RecordStore(join(privateRoot(), 'synthetic', target.name, 'provider.sqlite'));
  }
  close() {
    this.store.close();
  }
  get<T>(key: string): T {
    const item = this.store.read<T>(key);
    if (item === undefined) throw new Error('Provider has no ' + key + ' record.');
    return item;
  }
  operation<T>(id: string, intent: unknown, mutate: () => T, afterAccept?: AcceptedHook): T {
    const previous = this.store.read<Operation<T>>('op/' + id);
    function recover(op: Operation<T>): T {
      if (!isDeepStrictEqual(op.intent, intent)) throw new Error('Operation intent changed: ' + id);
      if (op.status !== 'applied')
        throw new Error('Ambiguous provider operation ' + id + '. Reconciliation required.');
      return op.result;
    }
    if (previous) return recover(previous);
    const result = this.store.transaction(() => {
      const raced = this.store.read<Operation<T>>('op/' + id);
      if (raced) return recover(raced);
      const result = mutate();
      this.store.set('op/' + id, { intent, status: 'applied', result });
      return result;
    });
    afterAccept?.(id, this);
    return result;
  }
  site(owner: string): Site {
    const existing = this.store.read<Site>('site');
    if (existing && (existing.owner !== owner || existing.name !== this.target.site))
      throw new Error('A different run owns the requested site.');
    const site = existing ?? { id: randomUUID(), name: this.target.site, owner };
    this.store.set('site', site);
    return site;
  }
  register(manifest: string): Definition {
    const existing = this.store.read<Definition>('definition');
    if (existing) {
      if (existing.manifest !== manifest)
        throw new Error('Rendering definition conflicts with the reviewed manifest.');
      checkDefinition(existing);
      return existing;
    }
    const templateId = randomUUID();
    const definition = {
      templateId,
      renderingId: randomUUID(),
      headingField: { id: randomUUID(), templateId },
      manifest,
    };
    this.store.set('definition', definition);
    return definition;
  }
  private savePage(page: Page) {
    page.revision = randomUUID();
    this.store.set('page', page);
    this.store.set('page/' + page.revision, page);
  }
  createPage(siteId: string, definition: Definition): string {
    if (this.store.read('page')) throw new Error('Page already exists outside the create intent.');
    const pageId = randomUUID();
    const placements: Placement[] = [];
    const slots: Slot[] = [];
    for (const [id, kind] of [
      ['header', 'header'],
      ['left', 'body'],
      ['right', 'body'],
      ['footer', 'footer'],
    ] as const) {
      const fixed = kind !== 'body';
      const order: string[] = [];
      if (fixed) {
        const uid = randomUUID();
        placements.push({
          uid,
          definitionId: kind,
          datasourceId: kind,
          parameters: {},
          binding: 'inherited',
          fixed: true,
          remove: 'denied',
        });
        order.push(uid);
      }
      slots.push({
        id,
        label: id[0].toUpperCase() + id.slice(1),
        axis: id === 'left' ? 'row' : 'stack',
        parentUid: null,
        kind,
        remove: fixed ? 'denied' : 'verified',
        insert: fixed ? 'denied' : 'verified',
        allowedDefinitions: fixed ? [] : [definition.renderingId],
        limit: fixed ? 1 : 8,
        order,
      });
    }
    const inventory: LayoutInventory = {
      target: this.target.name,
      site: this.target.site,
      pageId,
      route: this.target.route,
      language: this.target.locale,
      version: '1',
      effectiveLayout: 'final',
      variant: 'default',
      templateRevision: randomUUID(),
      baseRevision: randomUUID(),
      placements,
      slots,
    };
    this.savePage({ siteId, inventory, revision: '', title: 'Sample page' });
    return pageId;
  }
  datasource(templateId: string, heading: string): Datasource {
    const definition = this.get<Definition>('definition');
    checkDefinition(definition);
    if (templateId !== definition.templateId) throw new Error('Datasource template mismatch.');
    const item = {
      id: randomUUID(),
      revision: randomUUID(),
      locale: this.target.locale,
      templateId,
      heading,
    };
    this.saveDatasource(item);
    return item;
  }
  private saveDatasource(item: Datasource) {
    this.store.set('data/' + item.id, item);
    this.store.set('data/' + item.id + '/' + item.revision, item);
  }
  insert(intent: PlacementIntent): Placement {
    const page = this.get<Page>('page');
    const definition = this.get<Definition>('definition');
    const item = this.get<Datasource>('data/' + intent.datasourceId);
    if (
      item.templateId !== definition.templateId ||
      item.locale !== page.inventory.language ||
      intent.definitionId !== definition.renderingId
    )
      throw new Error('Insertion is not bound to this definition and locale.');
    const slot = page.inventory.slots.find((s) => s.id === intent.slot);
    if (
      !slot ||
      slot.insert !== 'verified' ||
      !slot.allowedDefinitions.includes(intent.definitionId) ||
      intent.position !== slot.order.length ||
      slot.order.length >= slot.limit
    )
      throw new Error('Insertion intent no longer fits its concrete slot.');
    const placement: Placement = {
      uid: randomUUID(),
      definitionId: intent.definitionId,
      datasourceId: intent.datasourceId,
      parameters: intent.parameters,
      componentName: 'FieldNote',
      fields: { heading: { value: item.heading } },
      binding: 'verified',
      fixed: false,
      remove: 'verified',
    };
    page.inventory.placements.push(placement);
    slot.order.push(placement.uid);
    page.inventory.baseRevision = randomUUID();
    this.savePage(page);
    return placement;
  }
  replaceLayout(draft: LayoutDraft, afterStagedSlot?: (slot: string) => void): Page {
    // operation() holds the provider's write transaction during validation and the entire replacement.
    const page = this.get<Page>('page');
    const orders = validateLayout(page.inventory, draft);
    for (const slot of page.inventory.slots) {
      slot.order = orders.get(slot.id)!;
      afterStagedSlot?.(slot.id);
    }
    page.inventory.baseRevision = randomUUID();
    this.savePage(page);
    return page;
  }
  editorSaveHeading(id: string, heading: string) {
    const item = this.get<Datasource>('data/' + id);
    item.revision = randomUUID();
    item.heading = heading;
    this.saveDatasource(item);
    return item;
  }
  editorSavePage(title: string) {
    this.store.transaction(() => {
      const page = this.get<Page>('page');
      page.title = title;
      page.inventory.baseRevision = randomUUID();
      this.savePage(page);
    });
  }
  snapshot(): Snapshot {
    const page = this.get<Page>('page');
    const datasources = page.inventory.placements
      .filter((p) => !p.fixed)
      .map((p) => this.get<Datasource>('data/' + p.datasourceId));
    return { page, datasources };
  }
  enqueue(confirmed: Snapshot): PublishReceipt {
    const { pageRevision, datasourceRevisions } = revisionSet(confirmed);
    const fixed = {
      page: this.get<Page>('page/' + pageRevision),
      datasources: confirmed.datasources.map((item) =>
        this.get<Datasource>('data/' + item.id + '/' + item.revision),
      ),
    };
    if (!isDeepStrictEqual(confirmed, fixed))
      throw new Error('Cannot select the exact confirmed provider revisions.');
    const receipt = { jobId: randomUUID(), pageRevision, datasourceRevisions };
    this.store.set('job/' + receipt.jobId, { status: 'queued', receipt });
    return receipt;
  }
  consume(jobId: string): Snapshot {
    return this.store.transaction(() => {
      const job = this.get<{ receipt: PublishReceipt; status: string }>('job/' + jobId);
      const page = this.get<Page>('page/' + job.receipt.pageRevision);
      const datasources = Object.entries(job.receipt.datasourceRevisions).map(([id, rev]) =>
        this.get<Datasource>('data/' + id + '/' + rev),
      );
      const snapshot = { page, datasources };
      this.store.set('published/' + jobId, snapshot);
      this.store.set('job/' + jobId, { ...job, status: 'complete' });
      return clone(snapshot);
    });
  }
}
