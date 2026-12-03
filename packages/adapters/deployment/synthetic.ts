import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { privateRoot } from '../../contracts/private.ts';
import type { Target } from '../cms/targets.ts';
import { RecordStore } from '../cms/record-store.ts';
import type { Snapshot } from '../cms/synthetic-cms.ts';

export type Deployment = { deploymentId: string; commit: string; buildId: string; host: string };
export type StagingPage = { deployment: Deployment; html: string };
export function htmlText(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class SyntheticHosts {
  delivery: RecordStore;
  staging: RecordStore;
  target: Target;
  constructor(target: Target) {
    if (target.provider !== 'synthetic') throw new Error('Synthetic hosts require a synthetic target.');
    const dir = join(privateRoot(), 'synthetic', target.name);
    this.target = target;
    this.delivery = new RecordStore(join(dir, 'delivery.sqlite'));
    this.staging = new RecordStore(join(dir, 'staging.sqlite'));
  }
  close() {
    this.delivery.close();
    this.staging.close();
  }
  deploy(build: { buildId: string; commit: string }): Deployment {
    return this.staging.transaction(() => {
      const enrolled = this.staging.read<Deployment>('deployment');
      if (enrolled && enrolled.commit === build.commit && enrolled.buildId === build.buildId) return enrolled;
      const deployment = {
        deploymentId: randomUUID(),
        commit: build.commit,
        buildId: build.buildId,
        host: this.target.stagingHost,
      };
      this.staging.set('deployment', deployment);
      return deployment;
    });
  }
  project(snapshot: Snapshot) {
    this.delivery.set('route', snapshot);
  }
  render() {
    const snapshot = this.delivery.read<Snapshot>('route');
    const deployment = this.staging.read<Deployment>('deployment');
    if (!snapshot || !deployment) throw new Error('Synthetic staging lacks deployment or published content.');
    const { inventory } = snapshot.page;
    const sections = inventory.slots.map((slot) => {
      const modules = slot.order
        .map((uid) => {
          const placement = inventory.placements.find((p) => p.uid === uid)!;
          if (placement.fixed)
            return '<span data-fixed="' + htmlText(uid) + '">' + htmlText(slot.label) + '</span>';
          const item = snapshot.datasources.find((d) => d.id === placement.datasourceId)!;
          return (
            '<article data-uid="' + htmlText(uid) + '"><h2>' + htmlText(item.heading) + '</h2></article>'
          );
        })
        .join('');
      return '<section data-slot="' + htmlText(slot.id) + '">' + modules + '</section>';
    });
    const html =
      '<!doctype html><html lang="' +
      htmlText(inventory.language) +
      '"><head><title>' +
      htmlText(snapshot.page.title) +
      '</title></head><body>' +
      sections.join('') +
      '</body></html>';
    this.staging.set('route', { deployment, html });
  }
}
