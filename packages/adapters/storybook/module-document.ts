import { digest } from '../../contracts/agents/index.ts';
import type { Evidence } from '../../contracts/agents/index.ts';
import { assembleSpecification, validateDraft } from '../../engines/specification/authorship.ts';
import { checkCriteria, checkShape, sectionGroups } from '../../engines/specification/model.ts';
import type { ModuleSpec, Requirement } from '../../engines/specification/model.ts';
import { categories } from '../../engines/specification/model.ts';

export type DocumentSource = Evidence & { label?: string; url?: string };

export function documentSourceLink(source?: string) {
  if (!source || !URL.canParse(source)) return;
  const url = new URL(source);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
  // Temporary download and authentication parameters are unsuitable as document references.
  if ([...url.searchParams.keys()].some(key => !['node-id', 'pageId'].includes(key))) return;
  url.hash = '';
  return url.href;
}

export function hasStructuredDocument(spec: ModuleSpec) {
  return Boolean(spec.overview && spec.sections?.length && checkCriteria(spec.requirements));
}

function validateDocument(body: unknown, title: string, sources: readonly Evidence[]) {
  if (!checkShape(body) || body.name !== title)
    throw new Error('Invalid or mismatched module specification for ' + title);
  const { name, overview, sections, fields, mapping, requirements } = body;
  const draft = validateDraft({ name, overview, sections, fields, mapping }, sources);
  assembleSpecification(draft, requirements);
  if (new Set(requirements.map(row => row.id)).size !== requirements.length)
    throw new Error('Invalid module specification: repeated criterion ID for ' + title);
  return body;
}

export function moduleDocument(body: unknown, title: string, sources: readonly DocumentSource[]) {
  const spec = validateDocument(body, title, sources);
  if (digest(spec.checks) !== digest(spec.sections!.map(section => section.behavior)))
    throw new Error('Module specification checks differ from its functional sections for ' + title);
  return moduleDocumentData(spec, digest(spec), sources);
}

export function templateDocument(body: ModuleSpec, revision: string, sources: readonly DocumentSource[]) {
  return moduleDocumentData(validateDocument(body, body.name, sources), revision, sources);
}

export function moduleDocumentData(body: ModuleSpec, revision: string, enrollment: readonly DocumentSource[] = []) {
  const sources: Requirement['evidence'] = [];
  function citations(evidence: Requirement['evidence']) {
    return evidence.map(source => {
      let index = sources.findIndex(ref => ref.artifactId === source.artifactId && ref.revision === source.revision && ref.locator === source.locator);
      if (index === -1) index = sources.push(source) - 1;
      return index + 1;
    });
  }
  const sections = (body.sections ?? []).map(section => ({
    id: section.id, group: section.group ?? 'Component elements', heading: section.heading,
    behavior: section.behavior, citations: citations(section.evidence),
  }));
  const criteria = body.requirements.map(criterion => ({
    id: criterion.id, category: criterion.category, sectionId: criterion.sectionId,
    behavior: criterion.behavior, verification: criterion.verification ?? [], citations: citations(criterion.evidence),
  }));
  return {
    name: body.name, revision, overview: body.overview,
    sources: sources.map(ref => {
      const record = enrollment.find(source => source.id === ref.artifactId && source.revision === ref.revision && source.locator === ref.locator);
      const url = documentSourceLink(record?.url);
      return { ...ref, ...(record?.label && { label: record.label }), ...(url && { url }) };
    }),
    groups: sectionGroups.map(name => ({ name, sections: sections.filter(section => section.group === name) })).filter(group => group.sections.length),
    categories: categories.map(name => ({ name, criteria: criteria.filter(criterion => criterion.category === name) })).filter(group => group.criteria.length),
  };
}
