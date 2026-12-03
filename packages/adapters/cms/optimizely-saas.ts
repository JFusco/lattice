import { providerRead } from './http.ts';
import { inspectReport, probe, type CmsProvider, type Connection } from './provider.ts';
import { clientPair, workerCredential } from './worker-access.ts';

type Optimizely = Connection & { applicationKey: string; environment: string };
export const optimizelySaas: CmsProvider<Optimizely> = {
  id: 'optimizely-saas',
  aliases: ['opti-saas'],
  label: 'Optimizely CMS (SaaS)',
  fields: ['applicationKey', 'environment'],
  credentials: ['management'],
  validate(t) {
    if (!/^[a-zA-Z0-9_-]+$/.test(t.applicationKey))
      throw new Error('Use the native Optimizely application key.');
  },
  async inspect(t, { environment, transport }) {
    const report = inspectReport(t, {
      environment: 'Application and host identity do not establish a nonproduction tier.',
      composition:
        'Content model, placement ownership and concurrent revision handling require qualification.',
      publication: 'Exact content version capture and independent Graph read-back require qualification.',
      assets: 'Application assetsRoot and media type or separate CMP asset store require qualification.',
      deployment: 'Deployment environment and reviewed build binding require qualification.',
    });
    let bearer: string | undefined;
    await probe(report, 'identity', async () => {
      const credentials = workerCredential(t, 'management', environment);
      if (credentials.trimStart().startsWith('{')) {
        const pair = clientPair(credentials);
        const auth = await providerRead(
          'https://api.cms.optimizely.com/oauth/token',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              client_id: pair.clientId,
              client_secret: pair.clientSecret,
              grant_type: 'client_credentials',
            }),
          },
          transport,
        );
        if (typeof auth.access_token !== 'string' || !auth.access_token)
          throw new Error('Optimizely sign-in returned no token.');
        bearer = auth.access_token;
      } else bearer = credentials;
      const result = await providerRead(
        'https://api.cms.optimizely.com/v1/applications/' + encodeURIComponent(t.applicationKey),
        { headers: { Authorization: 'Bearer ' + bearer } },
        transport,
      );
      if (
        result.key !== t.applicationKey ||
        !Array.isArray(result.hosts) ||
        !result.hosts.some((h) => h?.authority === t.stagingHost)
      )
        throw new Error('Application key or native application host differs from enrollment.');
      report.identity = { applicationKey: t.applicationKey, host: t.stagingHost };
      return 'Verified application key and registered staging hostname.';
    });
    await probe(report, 'authoring', async () => {
      if (!report.identity) throw new Error('Application identity unresolved.');
      const result = await providerRead(
        'https://api.cms.optimizely.com/v1/manifest?sections=locales,contentTypes',
        { headers: { Authorization: 'Bearer ' + bearer } },
        transport,
      );
      if (
        !Array.isArray(result.contentTypes) ||
        !Array.isArray(result.locales) ||
        !result.locales.some((l) => l?.key === t.locale)
      )
        throw new Error('Definition manifest or enrolled locale is unavailable.');
      return 'Read content definitions and enrolled locale.';
    });
    return report;
  },
};
