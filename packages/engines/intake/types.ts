export type Evidence = { locator: string; text: string };
export type Artifact = {
  id: string;
  label: string;
  source: string;
  revision: string;
  status: 'extracted' | 'partial' | 'reference-only' | 'unavailable';
  evidence: Evidence[];
  warnings: string[];
  original?: string;
  sample?: { contentDigest: string; viewport?: string; preview?: string };
  importedAt: string;
};
export type Extraction = Pick<Artifact, 'status' | 'evidence' | 'warnings'>;
export function extracted(evidence: Evidence[]): Extraction {
  return evidence.length
    ? { status: 'extracted', evidence, warnings: [] }
    : { status: 'partial', evidence: [], warnings: ['The reader found no extractable content.'] };
}
