import { isDeepStrictEqual } from 'node:util';
import type { Snapshot, PublishReceipt } from '../../adapters/cms/synthetic-cms.ts';
import { revisionSet } from '../../adapters/cms/synthetic-cms.ts';
import {
  htmlText,
  type Deployment,
  type StagingPage,
  type SyntheticHosts,
} from '../../adapters/deployment/synthetic.ts';

import type { BrowserPage } from '../../adapters/deployment/next-staging.ts';

export interface Verification {
  surface?: 'fixture-html' | 'reviewed-next-dom';
  nextBuildId?: string;
  status: 'verified' | 'open';
  stale: string[];
  deploymentId: string | null;
  commit: string | null;
}
export function verifyPublished(
  expected: Snapshot,
  publisher: PublishReceipt,
  expectedDeployment: Deployment,
  hosts: SyntheticHosts,
): Verification {
  const stale: string[] = [];
  const selected = revisionSet(expected);
  if (
    publisher.pageRevision !== selected.pageRevision ||
    !isDeepStrictEqual(selected.datasourceRevisions, publisher.datasourceRevisions)
  )
    stale.push('publisher');
  const delivery = hosts.delivery.read<Snapshot>('route');
  if (!isDeepStrictEqual(expected, delivery)) stale.push('Delivery');
  const staging = hosts.staging.read<StagingPage>('route');
  if (!isDeepStrictEqual(expectedDeployment, staging?.deployment)) stale.push('staging deployment');
  const html = staging?.html ?? '';
  const sections = [...html.matchAll(/<section data-slot="([^"]+)">([\s\S]*?)<\/section>/g)];
  let correct =
    sections.length === expected.page.inventory.slots.length &&
    html.includes('<title>' + htmlText(expected.page.title) + '</title>');
  for (const [index, slot] of expected.page.inventory.slots.entries()) {
    const section = sections[index];
    const rendered = section
      ? [
          ...section[2].matchAll(
            /<article data-uid="([^"]+)"><h2>([\s\S]*?)<\/h2><\/article>|<span data-fixed="([^"]+)">([\s\S]*?)<\/span>/g,
          ),
        ]
      : [];
    correct &&= section?.[1] === slot.id && rendered.length === slot.order.length;
    for (const [position, uid] of slot.order.entries()) {
      const placement = expected.page.inventory.placements.find((p) => p.uid === uid)!;
      const output = rendered[position];
      if (placement.fixed) correct &&= output?.[3] === uid && output[4] === htmlText(slot.label);
      else {
        const datasource = expected.datasources.find((d) => d.id === placement.datasourceId)!;
        correct &&= output?.[1] === uid && output[2] === htmlText(datasource.heading);
      }
    }
  }
  if (!correct) stale.push('staging content');
  return {
    surface: 'fixture-html',
    status: stale.length ? 'open' : 'verified',
    stale,
    deploymentId: staging?.deployment.deploymentId ?? null,
    commit: staging?.deployment.commit ?? null,
  };
}

export function verifyStagingDOM(expected: Snapshot, observed: BrowserPage): boolean {
  const inventory = expected.page.inventory;
  if (
    observed.status !== 200 ||
    observed.route !== inventory.route ||
    observed.slots.length !== inventory.slots.length
  )
    return false;
  return inventory.slots.every((slot, index) => {
    const section = observed.slots[index];
    if (section.id !== slot.id || section.placements.length !== slot.order.length) return false;
    return slot.order.every((uid, i) => {
      const native = inventory.placements.find((item) => item.uid === uid)!;
      const visible = section.placements[i];
      const heading = native.fixed
        ? null
        : expected.datasources.find((d) => d.id === native.datasourceId)?.heading;
      return (
        visible.visible &&
        visible.uid === uid &&
        visible.datasource === native.datasourceId &&
        isDeepStrictEqual(visible.parameters, native.parameters) &&
        visible.heading === heading
      );
    });
  });
}
