import { zipSync, strToU8 } from 'fflate';
import { isProjectSource, readMakeArchive } from './make-export.ts';
import type { Extraction } from '../../engines/intake/types.ts';
type Item = { type?: string; text?: string; uri?: string; resource?: { uri?: string; text?: string } };
async function responseData(response: Response) {
  if (!response.ok) throw new Error('Figma MCP returned HTTP ' + response.status);
  const body = await response.text();
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return JSON.parse(body);
  for (const line of body.split(/\r?\n/))
    if (line.startsWith('data:')) {
      const packet = JSON.parse(line.slice(5));
      if (packet.result || packet.error) return packet;
    }
  throw new Error('Figma MCP did not return a result');
}
export async function readMakeLink(url: URL): Promise<{ bytes?: Buffer; extraction: Extraction }> {
  const fileKey = url.pathname.split('/')[2];
  if (!/^[A-Za-z0-9]+$/.test(fileKey)) throw new Error('Missing Figma Make file key');
  const token = process.env.FIGMA_MCP_ACCESS_TOKEN;
  if (!token)
    return {
      extraction: {
        status: 'reference-only',
        evidence: [],
        warnings: [
          'Shared Make reference preserved. Supply its Download code ZIP, exported project folder, or a FIGMA_MCP_ACCESS_TOKEN with file access.',
        ],
      },
    };
  let session: string | undefined;
  let id = 0;
  async function call(method: string, params: unknown, notification = false) {
    const response = await fetch('https://mcp.figma.com/mcp', {
      method: 'POST',
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session, 'MCP-Protocol-Version': '2025-06-18' } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...(!notification ? { id: ++id } : {}), method, params }),
    });
    session = response.headers.get('Mcp-Session-Id') ?? session;
    if (notification && response.ok) return;
    const packet = await responseData(response);
    if (packet.error) throw new Error('Figma MCP could not complete ' + method);
    return packet.result;
  }
  await call('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'lattice', version: '1' },
  });
  await call('notifications/initialized', {}, true);
  const context = await call('tools/call', {
    name: 'get_design_context',
    arguments: { fileKey, nodeId: '0:1' },
  });
  if (context.isError) throw new Error('Figma Make source access was denied or unavailable.');
  const prefix = 'file://figma/make/source/' + fileKey + '/';
  const sources = new Set<string>();
  for (const item of (context.content ?? []) as Item[]) {
    for (const uri of [
      item.uri,
      item.resource?.uri,
      ...(item.text?.match(/file:\/\/figma\/make\/source\/[^\s<>"')\]]+/g) ?? []),
    ])
      if (uri?.startsWith(prefix)) sources.add(uri);
  }
  if (!sources.size) throw new Error('No Make source resources returned. Import the designer’s code ZIP.');
  const files: Record<string, Uint8Array> = Object.create(null);
  const missing: string[] = [];
  // Code-unit order keeps the snapshot bytes independent of the server's discovery order.
  for (const uri of [...sources].sort()) {
    const name = decodeURIComponent(uri.slice(prefix.length));
    const resources = await call('resources/read', { uri });
    let text: string | undefined;
    for (const item of (resources.contents ?? []) as Item[])
      if (item.uri === uri && typeof item.text === 'string') text = item.text;
    if (text !== undefined) files[name] = strToU8(text);
    else if (isProjectSource(name)) missing.push(name);
  }
  const unread = 'Figma Make returned no source text for ' + missing.join(', ') + '.';
  if (missing.length && !Object.keys(files).length) throw new Error(unread);
  const bytes = Buffer.from(zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) }));
  const extraction = readMakeArchive(bytes, '.zip');
  if (!missing.length) return { bytes, extraction };
  return {
    bytes,
    extraction: {
      ...extraction,
      status: 'partial',
      warnings: [...extraction.warnings, unread + ' The source snapshot is incomplete.'],
    },
  };
}
