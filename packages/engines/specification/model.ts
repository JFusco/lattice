import { compileContract } from '../../contracts/validate.ts';
export type Field = { name: string; templateId: string | null; fieldId: string | null };
export type Requirement = {
  id: string;
  behavior: string;
  verification?: string[];
  evidence: { artifactId: string; revision: string; locator: string }[];
};
export type ModuleSpec = {
  name: string;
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
export const moduleSchema = object(
  {
    name: string,
    requirements: array(
      object(
        {
          id: string,
          behavior: string,
          evidence: array(reference),
          verification: array({ enum: ['vitest', 'browser', 'cms'] }),
        },
        ['id', 'behavior', 'evidence'],
      ),
    ),
    fields: array(object({ name: string, templateId: nullable, fieldId: nullable }), 0),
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
