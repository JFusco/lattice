import { execFileSync } from 'node:child_process';
import type { Connection } from './provider.ts';

// Call only inside the worker that performs the enrolled operation.
export function workerCredential(
  target: Connection,
  role: string,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const ref = target.credentials[role];
  let value: string | undefined;
  if (ref.startsWith('env:')) value = environment[ref.slice(4)];
  if (ref.startsWith('keychain:') && process.platform === 'darwin') {
    try {
      value = execFileSync(
        '/usr/bin/security',
        ['find-generic-password', '-a', target.name, '-s', ref.slice(9), '-w'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 },
      ).trimEnd();
    } catch {
      /* Report the connection and role without returning provider output. */
    }
  }
  if (ref.startsWith('fixture:') && target.provider === 'synthetic')
    value = [target.name, role, ref.slice(8)].join('/');
  if (!value?.trim())
    throw new Error(target.name + ' ' + role + ': credential unavailable in the delivery worker.');
  return value;
}

export function clientPair(value: string): { clientId: string; clientSecret: string } {
  let result;
  try {
    result = JSON.parse(value);
  } catch {
    throw new Error('Expected a worker credential containing clientId and clientSecret.');
  }
  if (
    typeof result?.clientId !== 'string' ||
    !result.clientId ||
    typeof result.clientSecret !== 'string' ||
    !result.clientSecret
  )
    throw new Error('Incomplete automation client.');
  return { clientId: result.clientId, clientSecret: result.clientSecret };
}

export async function accessToken(value: string, transport: typeof fetch): Promise<string> {
  if (!value.trimStart().startsWith('{')) return value;
  const { clientId, clientSecret } = clientPair(value);
  let response: Response;
  try {
    response = await transport('https://auth.sitecorecloud.io/oauth/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        audience: 'https://api.sitecorecloud.io',
      }),
    });
  } catch {
    throw new Error('Sitecore automation client sign-in unavailable.');
  }
  if (!response.ok) throw new Error('Sitecore sign-in returned HTTP ' + response.status + '.');
  const body = await response.json().catch(() => null);
  if (typeof body?.access_token !== 'string' || !body.access_token)
    throw new Error('Sitecore sign-in returned no access token.');
  return body.access_token;
}
