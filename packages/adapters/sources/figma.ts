import type { Extraction } from '../../engines/intake/types.ts';

// Figma links retain a usable identity when the account cannot fetch the frame.
export async function readFigma(url: URL): Promise<{ bytes: Buffer; extraction: Extraction }> {
  const key = url.pathname.match(/^\/(?:design|file)\/([a-zA-Z0-9]+)(?:\/|$)/)?.[1];
  const nodeId = url.searchParams.get('node-id')?.replace(/^(\d+)-(\d+)$/, '$1:$2');
  if (!key || !nodeId) throw new Error('Select a Figma frame with a node-id.');
  if (!process.env.FIGMA_ACCESS_TOKEN)
    throw new Error('Figma frame access requires FIGMA_ACCESS_TOKEN in the importing process.');
  const query = new URLSearchParams({ ids: nodeId });
  const version = url.searchParams.get('version-id');
  if (version) query.set('version', version);
  const response = await fetch('https://api.figma.com/v1/files/' + key + '/nodes?' + query, {
    headers: { 'X-Figma-Token': process.env.FIGMA_ACCESS_TOKEN },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('Figma returned HTTP ' + response.status);
  const result = await response.json();
  const node = result.nodes?.[nodeId]?.document;
  if (!node || !result.version || (version && result.version !== version))
    throw new Error('Frame or requested Figma revision was unavailable');
  type FrameNode = {
    id: string;
    name: string;
    type: string;
    characters?: string;
    layoutMode?: string;
    absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
    children?: FrameNode[];
  };
  const evidence: { locator: string; text: string }[] = [];
  function visit(n: FrameNode) {
    evidence.push({
      locator: key + '@' + result.version + '#' + n.id,
      text: JSON.stringify({
        name: n.name,
        type: n.type,
        characters: n.characters,
        layout: n.layoutMode,
        bounds: n.absoluteBoundingBox,
      }),
    });
    for (const child of n.children ?? []) visit(child);
  }
  visit(node);
  return {
    bytes: Buffer.from(JSON.stringify(result)),
    extraction: { status: 'extracted', evidence, warnings: [] },
  };
}
