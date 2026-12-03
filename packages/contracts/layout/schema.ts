import { identityFields } from '../../engines/composition/index.ts';

const id = { type: 'string', minLength: 1 };
export const layoutDraftSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'urn:lattice:layout-draft:1',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', ...identityFields, 'moves'],
  properties: {
    schemaVersion: { const: 1 },
    ...Object.fromEntries(identityFields.map((field) => [field, id])),
    moves: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['uid', 'fromSlotId', 'toSlotId', 'position'],
        properties: { uid: id, fromSlotId: id, toSlotId: id, position: { type: 'integer', minimum: 0 } },
      },
    },
  },
};
