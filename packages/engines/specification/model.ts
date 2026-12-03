import { compileContract } from '../../contracts/validate.ts';

const authoringSources = ['starter-contract', 'functional-specification', 'proposed'] as const;
export type FieldAuthoring = {
  source: (typeof authoringSources)[number];
  type?: string;
  required?: boolean;
  recommendedMaxCharacters?: number;
};
export type Field = {
  name: string;
  templateId: string | null;
  fieldId: string | null;
  authoring?: FieldAuthoring;
};
export const categories = ['CMS authoring', 'Rendering and display', 'Interactions', 'Accessibility', 'Responsive behavior', 'Empty states'] as const;
export const sectionGroups = ['Layout and structure', 'Component elements', 'Style options'] as const;
export type Section = { group?: (typeof sectionGroups)[number]; id: string; heading: string; behavior: string; evidence: Requirement['evidence'] };
export type Requirement = {
  sectionId?: string;
  category?: (typeof categories)[number];
  id: string;
  behavior: string;
  verification?: string[];
  evidence: { artifactId: string; revision: string; locator: string }[];
};
export type ModuleSpec = {
  name: string;
  overview?: string;
  sections?: Section[];
  requirements: Requirement[];
  fields: Field[];
  checks: string[];
  mapping?: {
    decision: 'reuse' | 'extend' | 'new';
    component: string;
    renderingId: string | null;
    reason: string;
  };
};
const string = { type: 'string', minLength: 1 };
const nullable = { anyOf: [string, { type: 'null' }] };
function object(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: 'object', additionalProperties: false, properties, required };
}
function array(items: object, minItems = 1) {
  return { type: 'array', minItems, items };
}
const reference = object({ artifactId: string, revision: string, locator: string });
const fieldAuthoring = object(
  {
    source: { enum: authoringSources },
    type: { ...string, pattern: '\\S' },
    required: { type: 'boolean' },
    recommendedMaxCharacters: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  },
  ['source'],
);
const section = object(
  { id: string, group: { enum: sectionGroups }, heading: string, behavior: string, evidence: array(reference) },
  ['id', 'heading', 'behavior', 'evidence'],
);
const criterion = {
  id: string, behavior: string, evidence: array(reference),
  sectionId: string, category: { enum: categories }, verification: array({ enum: ['vitest', 'browser', 'cms'] }),
};
export const criteriaSchema = array(object(criterion));
export const checkCriteria = compileContract<Requirement[]>(criteriaSchema);
export const moduleSchema = object(
  {
    name: string,
    overview: string,
    sections: array(section),
    requirements: array(object(criterion, ['id', 'behavior', 'evidence'])),
    fields: array(
      object(
        { name: string, templateId: nullable, fieldId: nullable, authoring: fieldAuthoring },
        ['name', 'templateId', 'fieldId'],
      ),
      0,
    ),
    checks: array(string),
    mapping: object({
      decision: { enum: ['reuse', 'extend', 'new'] },
      component: string,
      renderingId: nullable,
      reason: string,
    }),
  },
  ['name', 'requirements', 'fields', 'checks', 'mapping'],
);
export const checkShape = compileContract<ModuleSpec>(moduleSchema);

const { name, overview, sections, fields, mapping } = moduleSchema.properties;
export const functionalSchema = object({ name, overview, sections, fields, mapping });
export type FunctionalSpec = Pick<ModuleSpec, 'name' | 'fields' | 'mapping'> & { overview: string; sections: Section[] };
export const checkFunctional = compileContract<FunctionalSpec>(functionalSchema);
