export async function providerRead(
  url: string,
  options: RequestInit,
  transport: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await transport(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Provider read unavailable.');
  }
  if (!res.ok) throw new Error('Provider returned HTTP ' + res.status + '.');
  const value = await res.json().catch(() => {
    throw new Error('Provider returned invalid JSON.');
  });
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Provider returned an invalid response.');
  return value as Record<string, unknown>;
}
