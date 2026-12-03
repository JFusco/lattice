import type { Target } from '../cms/targets.ts';
import { providerRead } from '../cms/http.ts';

export async function readDeployment(
  target: Target,
  id: string | null,
  token: string,
  transport?: typeof fetch,
) {
  if (!id) throw new Error('Environment has no successful deployment to inspect.');
  const result = await providerRead(
    'https://xmclouddeploy-api.sitecorecloud.io/api/deployments/v1/' + encodeURIComponent(id),
    { headers: { Authorization: 'Bearer ' + token } },
    transport,
  );
  if (
    result.id !== id ||
    result.environmentId !== target.environment ||
    result.projectId !== target.project ||
    result.organizationId !== target.organization ||
    !result.commitId ||
    !result.buildId ||
    result.isDeploymentFailed !== false ||
    result.isCanceled !== false ||
    !result.deploymentCompletedAt
  )
    throw new Error('Deployment identity or completion evidence is missing.');
  return { id, commit: String(result.commitId), buildId: String(result.buildId) };
}
