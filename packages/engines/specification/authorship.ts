import { readFile } from 'node:fs/promises';
import { digest } from '../../contracts/agents/index.ts';
import type { Evidence } from '../../contracts/agents/index.ts';
import { checkCriteria, checkFunctional, criteriaSchema, functionalSchema } from './model.ts';
import type { FunctionalSpec, ModuleSpec } from './model.ts';

export async function writingGuidance(stage: string) {
  if (stage !== 'write-functional-spec' && stage !== 'specify-module') return;
  const functional = stage === 'write-functional-spec';
  const skill = functional ? 'ba-spec-writer' : 'acceptance-criteria-writer';
  return {
    skill, schema: functional ? functionalSchema : criteriaSchema,
    instructions: await readFile(new URL('../../../skills/' + skill + '/SKILL.md', import.meta.url), 'utf8'),
  };
}

export function validateDraft(value: unknown, inputs: readonly Evidence[]): FunctionalSpec {
  if (!checkFunctional(value)) throw new Error('Invalid module spec draft: ' + JSON.stringify(checkFunctional.errors));
  if (new Set(value.sections.map(section => section.id)).size !== value.sections.length)
    throw new Error('Invalid module spec draft: duplicate section ID');
  for (const section of value.sections)
    for (const ref of section.evidence)
      if (!inputs.some(input => input.id === ref.artifactId && input.revision === ref.revision && input.locator === ref.locator))
        throw new Error('Specification cites an unassigned source for ' + section.id);
  return value;
}

export function assembleSpecification(draft: FunctionalSpec, value: unknown): ModuleSpec {
  if (!checkCriteria(value)) throw new Error('Invalid module spec criteria: ' + JSON.stringify(checkCriteria.errors));
  const covered = new Set<string>();
  for (const criterion of value) {
    const section = draft.sections.find(section => section.id === criterion.sectionId);
    if (!section || criterion.evidence.some(ref => !section.evidence.some(source => digest(source) === digest(ref))))
      throw new Error('Invalid module spec criterion source or section: ' + criterion.id);
    covered.add(section.id);
  }
  if (covered.size !== draft.sections.length) throw new Error('Invalid module spec: section lacks acceptance criteria');
  return { ...draft, requirements: value, checks: draft.sections.map(section => section.behavior) };
}
