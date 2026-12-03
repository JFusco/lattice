import { providerRead } from './http.ts';
import { inspectReport, probe, type CmsProvider, type Connection } from './provider.ts';
import { workerCredential } from './worker-access.ts';

type Stack = Connection & { region: string; environment: string; environmentUid: string; branch: string };
const regions = new Set(['na', 'eu', 'au', 'azure-na', 'azure-eu', 'gcp-na', 'gcp-eu']);
export const contentstack: CmsProvider<Stack> = {
  id: 'contentstack',
  label: 'Contentstack',
  fields: ['region', 'environment', 'environmentUid', 'branch'],
  credentials: ['stackKey', 'management', 'delivery'],
  validate(t) {
    if (
      !regions.has(t.region) ||
      !/^blt[a-zA-Z0-9]+$/.test(t.environmentUid) ||
      !/^[a-zA-Z0-9_-]+$/.test(t.branch)
    )
      throw new Error('Expected a documented Contentstack region, native environment UID and branch.');
  },
  async inspect(t, { environment, transport }) {
    const report = inspectReport(t, {
      composition: 'Entry composition and version-conditional update require qualification.',
      publication: 'Branch and exact entry/dependency publication require qualification.',
      assets: 'Asset folder, locale and native asset revision reconciliation require qualification.',
      deployment: 'Deployment provider and reviewed build binding require qualification.',
    });
    const get = (role: string) => workerCredential(t, role, environment);
    const management = t.region === 'na' ? 'api.contentstack.io' : t.region + '-api.contentstack.com';
    const delivery = t.region === 'na' ? 'cdn.contentstack.io' : t.region + '-cdn.contentstack.com';
    await probe(report, 'identity', async () => {
      const result = await providerRead(
        'https://' + management + '/v3/environments/' + encodeURIComponent(t.environment),
        { headers: { api_key: get('stackKey'), authorization: get('management'), branch: t.branch } },
        transport,
      );
      const record = result.environment as { name?: string; uid?: string } | null;
      if (record?.name !== t.environment || record.uid !== t.environmentUid)
        throw new Error('Native publishing environment does not match enrollment.');
      report.identity = { region: t.region, environment: record.name, uid: record.uid };
      return 'Native publishing environment matched the stack-scoped management read.';
    });
    await probe(report, 'delivery', async () => {
      if (!report.identity) throw new Error('Native environment identity unresolved.');
      const url = new URL('https://' + delivery + '/v3/content_types');
      url.searchParams.set('environment', t.environment);
      url.searchParams.set('limit', '1');
      const result = await providerRead(
        url.href,
        { headers: { api_key: get('stackKey'), access_token: get('delivery'), branch: t.branch } },
        transport,
      );
      if (!Array.isArray(result.content_types)) throw new Error('Unexpected Content Delivery API response.');
      return 'Read the content type list using the delivery credential for the enrolled branch and environment.';
    });
    return report;
  },
};
