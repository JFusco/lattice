import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { extracted } from '../../engines/intake/types.ts';
type Node = Record<string, unknown>;

export function readWord(bytes: Uint8Array) {
  const doc = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.name !== 'word/document.xml') return false;
      if (entry.originalSize > 64 * 1024 * 1024)
        throw new Error('Word document XML exceeds the extraction limit.');
      return true;
    },
  })['word/document.xml'];
  if (!doc) throw new Error('Missing Word document body');
  const tree = new XMLParser({
    preserveOrder: true,
    trimValues: false,
    parseTagValue: false,
    removeNSPrefix: true,
  }).parse(strFromU8(doc));
  const paragraphs: string[] = [];
  function visit(nodes: Node[], paragraph?: number) {
    for (const node of nodes)
      for (const [key, value] of Object.entries(node)) {
        if (key === 'p' && Array.isArray(value)) {
          paragraphs.push('');
          visit(value, paragraphs.length - 1);
        } else if (key === '#text' && paragraph !== undefined) paragraphs[paragraph] += String(value);
        else if (key === 'tab' && paragraph !== undefined) paragraphs[paragraph] += '\t';
        else if (key === 'br' && paragraph !== undefined) paragraphs[paragraph] += '\n';
        else if (Array.isArray(value)) visit(value, paragraph);
      }
  }
  visit(tree);
  return extracted(
    paragraphs.map((text, i) => ({ locator: 'paragraph:' + (i + 1), text })).filter((row) => row.text.trim()),
  );
}
