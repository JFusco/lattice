import type { Target } from './targets.ts';

const deployApi = 'https://xmclouddeploy-api.sitecorecloud.io';
const edgeApi = 'https://edge-platform.sitecorecloud.io/v1/content/api/graphql/v1';

import { providerRead } from './http.ts';

export async function environmentIdentity(target: Target, token: string, transport?: typeof fetch) {
  const result = await providerRead(
    deployApi + '/api/environments/v1/' + encodeURIComponent(target.environment),
    { headers: { Authorization: 'Bearer ' + token } },
    transport,
  );
  const tier = String(result.tenantType).toLowerCase().replace(/[-_ ]/g, '');
  if (
    result.id !== target.environment ||
    result.projectId !== target.project ||
    result.organizationId !== target.organization ||
    result.isDeleted !== false ||
    tier !== 'nonproduction'
  )
    throw new Error(
      'Provider environment does not match the enrolled nonproduction organization, project and environment.',
    );
  if (typeof result.host !== 'string' || !result.host)
    throw new Error('Provider did not identify the authoring host.');
  const host = new URL(result.host.includes('://') ? result.host : 'https://' + result.host);
  if (
    host.protocol !== 'https:' ||
    host.username ||
    host.password ||
    host.port ||
    host.pathname !== '/' ||
    host.search ||
    host.hash
  )
    throw new Error('Invalid provider authoring host.');
  return {
    organization: target.organization,
    project: target.project,
    environment: target.environment,
    host: host.origin,
    deploymentId:
      typeof result.lastSuccessfulDeploymentId === 'string' ? result.lastSuccessfulDeploymentId : null,
  };
}

async function graphql(
  url: string,
  headers: Record<string, string>,
  query: string,
  variables: Record<string, string>,
  transport?: typeof fetch,
) {
  const response = await providerRead(
    url,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    },
    transport,
  );
  if (response.errors || !response.data || typeof response.data !== 'object')
    throw new Error('GraphQL read failed.');
  return response.data as Record<string, unknown>;
}

export async function readCollection(
  target: Target,
  host: string,
  token: string,
  publishPermissions: boolean,
  transport?: typeof fetch,
) {
  const path = '/sitecore/content/' + target.collection;
  const selection = publishPermissions ? 'itemId path canPublish' : 'itemId path';
  const result = await graphql(
    host + '/sitecore/api/authoring/graphql/v1',
    { Authorization: 'Bearer ' + token },
    'query Collection($path:String!){item(where:{path:$path,database:"master"}){' + selection + '}}',
    { path },
    transport,
  );
  const item = result.item as { itemId?: unknown; path?: unknown; canPublish?: unknown } | null;
  if (typeof item?.itemId !== 'string' || item.path !== path)
    throw new Error('Enrolled collection unavailable to this principal.');
  if (publishPermissions && item.canPublish !== true)
    throw new Error('Publishing principal cannot publish the enrolled collection.');
  return item.itemId;
}

export async function readDeliveryLayout(target: Target, key: string, transport?: typeof fetch) {
  const data = await graphql(
    edgeApi,
    { sc_apikey: key },
    'query Route($site:String!,$route:String!,$language:String!){layout(site:$site,routePath:$route,language:$language){item{path rendered}}}',
    { site: target.site, route: target.route, language: target.locale },
    transport,
  );
  if (!Object.hasOwn(data, 'layout')) throw new Error('Delivery omitted its layout response.');
  return data.layout;
}

export const sitecoreWriteCapabilities = {
  site: 'Requires an environment-bound site creation surface and attributable operation receipt.',
  registration:
    'Requires a qualified writer, reviewed manifest and native template, field and rendering read-back.',
  composition:
    'Requires attributable insertion, distinct native datasources and reconciliation after lost acknowledgement.',
  layout: 'Requires revision-conditional replacement or CMS-enforced isolation through completion.',
  publication:
    'Requires exact page and datasource revision selection or protection through queue consumption.',
} as const;
