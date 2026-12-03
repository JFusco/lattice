import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { runDirectory } from '../../contracts/private.ts';
import { RecordStore } from '../../adapters/cms/record-store.ts';
import { readNativeTarget, type Target } from '../../adapters/cms/targets.ts';
import { testTarget } from '../../adapters/cms/test-target.ts';
import {
  SyntheticCms,
  displayInventory,
  checkDefinition,
  type AcceptedHook,
  type Datasource,
  type Definition,
  type Page,
  type PlacementIntent,
  type PublishReceipt,
  type Snapshot,
} from '../../adapters/cms/synthetic-cms.ts';
import { SyntheticHosts } from '../../adapters/deployment/synthetic.ts';
import { readSelectedLayout, type DraftReceipt, type ReviewBuild } from '../../adapters/storybook/storage.ts';
import { validateLayout, type LayoutInventory } from '../composition/index.ts';
import { verifyPublished, verifyStagingDOM, type Verification } from '../verification/published.ts';

export interface SyntheticDeliveryReceipt {
  runId: string;
  targetName: string;
  siteId: string;
  pageId: string;
  status: 'verified' | 'open';
  selection: DraftReceipt;
  confirmation: Snapshot;
  publish: PublishReceipt;
  verification: Verification;
}
export interface DeliveryHooks {
  afterAccept?: AcceptedHook;
  beforeLayout?: (cms: SyntheticCms) => void;
  afterStagedSlot?: (slot: string) => void;
  afterConfirm?: (cms: SyntheticCms) => void;
  afterEnqueue?: (cms: SyntheticCms) => void;
  beforeVerify?: (hosts: SyntheticHosts) => void;
}

class Delivery {
  target: Target;
  runId: string;
  ledger: RecordStore;
  cms: SyntheticCms;
  constructor(runId: string, target: Target) {
    this.runId = runId;
    this.target = target;
    this.ledger = new RecordStore(join(runDirectory(runId), 'delivery.sqlite'));
    this.cms = new SyntheticCms(target);
    try {
      this.bind('target', target);
    } catch (error) {
      this.close();
      throw error;
    }
  }
  close() {
    this.ledger.close();
    this.cms.close();
  }
  freeze<T>(key: string, build: () => T): T {
    return this.ledger.transaction(() => {
      const existing = this.ledger.read<T>(key);
      if (existing !== undefined) return existing;
      const created = build();
      this.ledger.set(key, created);
      return created;
    });
  }
  bind<T>(key: string, value: T): T {
    const frozen = this.freeze(key, () => value);
    if (!isDeepStrictEqual(frozen, value)) throw new Error('Run scope or persisted intent changed: ' + key);
    return frozen;
  }
  write<T>(name: string, intent: unknown, apply: () => T, hooks: DeliveryHooks): T {
    this.bind('intent/' + name, intent);
    const key = this.runId + '/' + name;
    const result = this.cms.operation(key, intent, apply, hooks.afterAccept);
    return this.bind('receipt/' + name, result);
  }
  prepare(hooks: DeliveryHooks): LayoutInventory {
    const frozen = this.ledger.read<LayoutInventory>('original-inventory');
    if (frozen) return frozen;
    const { cms, target } = this;
    const plan = this.freeze('composition', () => ({
      site: target.site,
      route: target.route,
      locale: target.locale,
      priorPage: cms.store.read<Page>('page')?.inventory ?? null,
      placements: [
        { key: 'first', heading: 'First sample', theme: 'light', slot: 'left', position: 0 },
        { key: 'second', heading: 'Second sample', theme: 'dark', slot: 'left', position: 1 },
      ],
    }));
    if (plan.priorPage) throw new Error('Route already has a page outside this composition intent.');
    const site = this.write(
      'site',
      { name: target.site, collection: target.collection },
      () => cms.site(this.runId),
      hooks,
    );
    const manifest = 'editable-heading-v1';
    const definition = this.write(
      'definition',
      { siteId: site.id, manifest },
      () => cms.register(manifest),
      hooks,
    );
    checkDefinition(cms.get<Definition>('definition'));
    const pageId = this.write(
      'page',
      { siteId: site.id, route: target.route, locale: target.locale },
      () => cms.createPage(site.id, definition),
      hooks,
    );
    const ids = new Set<string>();
    for (const item of plan.placements) {
      const created = this.write(
        'datasource-' + item.key,
        {
          pageId,
          templateId: definition.templateId,
          field: definition.headingField.id,
          locale: target.locale,
          heading: item.heading,
        },
        () => cms.datasource(definition.templateId, item.heading),
        hooks,
      );
      const data = cms.get<Datasource>('data/' + created.id);
      if (
        data.templateId !== definition.templateId ||
        data.locale !== target.locale ||
        data.heading !== item.heading ||
        ids.has(data.id)
      )
        throw new Error('Datasource creation read-back failed for ' + item.key + '.');
      ids.add(data.id);
    }
    for (const item of plan.placements) {
      const data = this.ledger.read<Datasource>('receipt/datasource-' + item.key)!;
      const intent: PlacementIntent = {
        definitionId: definition.renderingId,
        datasourceId: data.id,
        parameters: { theme: item.theme },
        slot: item.slot,
        position: item.position,
      };
      const placed = this.write('insert-' + item.key, { pageId, ...intent }, () => cms.insert(intent), hooks);
      const inventory = cms.get<Page>('page').inventory;
      const candidates = inventory.placements.filter(
        (p) =>
          p.datasourceId === data.id &&
          p.definitionId === intent.definitionId &&
          isDeepStrictEqual(p.parameters, intent.parameters),
      );
      const slot = inventory.slots.find((s) => s.id === intent.slot)!;
      if (
        candidates.length !== 1 ||
        candidates[0].uid !== placed.uid ||
        slot.order[intent.position] !== placed.uid
      )
        throw new Error('Ambiguous placement read-back in ' + intent.slot + '.');
    }
    const inventory = cms.get<Page>('page').inventory;
    if (
      inventory.placements.filter((p) => !p.fixed).length !== 2 ||
      inventory.slots.find((slot) => slot.id === 'right')!.order.length
    )
      throw new Error('Page composition differs from the two enrolled placement intents.');
    return this.bind('original-inventory', inventory);
  }
}

async function openDelivery(runId: string, name: string) {
  const target = readNativeTarget(name, 'synthetic');
  const report = await testTarget(name);
  const blocked = report.checks.find((c) => c.status === 'blocked');
  if (blocked) throw new Error(blocked.detail);
  return new Delivery(runId, target);
}

export async function prepareSyntheticPage(
  runId: string,
  targetName: string,
  hooks: DeliveryHooks = {},
): Promise<LayoutInventory> {
  const runtime = await openDelivery(runId, targetName);
  try {
    return runtime.prepare(hooks);
  } finally {
    runtime.close();
  }
}

export async function runSyntheticDelivery(
  runId: string,
  targetName: string,
  options: { build: ReviewBuild & { applicationDir?: string }; editHeading?: string },
  hooks: DeliveryHooks = {},
): Promise<SyntheticDeliveryReceipt> {
  const { build } = options;
  if (build.runId !== runId || build.target !== targetName)
    throw new Error('Build is not enrolled in this run and target.');
  const runtime = await openDelivery(runId, targetName);
  const hosts = new SyntheticHosts(runtime.target);
  const { cms } = runtime;
  try {
    const inventory = runtime.prepare(hooks);
    const selected = await readSelectedLayout(runDirectory(runId), build, inventory);
    runtime.bind('selection', selected.receipt);
    const deployment = runtime.freeze('deployment', () => hosts.deploy(build));
    const expectedOrders = validateLayout(inventory, selected.draft);
    hooks.beforeLayout?.(cms);
    const delivered = runtime.write(
      'layout',
      { selection: selected.receipt, moves: selected.draft.moves },
      () => cms.replaceLayout(selected.draft, hooks.afterStagedSlot),
      hooks,
    );
    const selectedPage = cms.get<Page>('page');
    const confirmedAlready = runtime.ledger.read<Snapshot>('confirmation');
    if (!confirmedAlready) {
      if (selectedPage.inventory.baseRevision !== delivered.inventory.baseRevision)
        throw new Error('Layout revision changed before confirmation.');
      if (
        !isDeepStrictEqual(selectedPage.inventory.placements, inventory.placements) ||
        selectedPage.inventory.slots.some((s) => !isDeepStrictEqual(expectedOrders.get(s.id), s.order))
      )
        throw new Error('Delivered placements differ from the selected layout.');
    }
    const edited = inventory.placements.find((p) => !p.fixed)!;
    const heading = options.editHeading ?? 'Edited sample heading';
    if (!heading.trim()) throw new Error('The editor heading must be nonempty.');
    runtime.write(
      'editor-heading',
      { id: edited.datasourceId, heading },
      () => cms.editorSaveHeading(edited.datasourceId, heading),
      hooks,
    );
    const confirmation = runtime.freeze('confirmation', () =>
      cms.store.transaction(() => {
        const snapshot = cms.snapshot();
        if (
          !isDeepStrictEqual(snapshot.page.inventory, delivered.inventory) ||
          snapshot.datasources.length !== 2 ||
          snapshot.datasources.find((d) => d.id === edited.datasourceId)?.heading !== heading
        )
          throw new Error('Selected layout or editor heading diverged before confirmation.');
        return snapshot;
      }),
    );
    hooks.afterConfirm?.(cms);
    const publish = runtime.write('publish', confirmation, () => cms.enqueue(confirmation), hooks);
    hooks.afterEnqueue?.(cms);
    const published = cms.consume(publish.jobId);
    hosts.project(published);
    hosts.render();
    hooks.beforeVerify?.(hosts);
    const verification = verifyPublished(confirmation, publish, deployment, hosts);
    if (build.applicationDir) {
      const { inspectStaging } = await import('../../adapters/deployment/next-staging.ts');
      const edge = hosts.delivery.read<Snapshot>('route');
      if (!edge) throw new Error('Delivery has no published route for staging.');
      const browser = await inspectStaging({ ...build, applicationDir: build.applicationDir }, edge);
      verification.surface = 'reviewed-next-dom';
      verification.nextBuildId = browser.nextBuildId;
      if (!verifyStagingDOM(confirmation, browser)) {
        verification.status = 'open';
        verification.stale.push('reviewed staging DOM');
      }
    }
    return {
      runId,
      targetName,
      status: verification.status,
      siteId: confirmation.page.siteId,
      pageId: inventory.pageId,
      selection: selected.receipt,
      confirmation,
      publish,
      verification,
    };
  } finally {
    hosts.close();
    runtime.close();
  }
}

export async function readSyntheticInventory(runId: string, name: string): Promise<LayoutInventory> {
  const runtime = await openDelivery(runId, name);
  try {
    const enrolled = runtime.ledger.read<LayoutInventory>('original-inventory');
    const record = runtime.cms.get<Page>('page');
    if (
      !enrolled ||
      enrolled.pageId !== record.inventory.pageId ||
      runtime.cms.get<{ owner: string }>('site').owner !== runId
    )
      throw new Error('Page is not owned by this run.');
    return displayInventory(runtime.cms.store.transaction(() => runtime.cms.snapshot()));
  } finally {
    runtime.close();
  }
}
