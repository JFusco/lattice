import { Ajv2020 } from 'ajv/dist/2020.js';
const validator = new Ajv2020({
  strict: true,
  allErrors: true,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
});
export function compileContract<T = unknown>(schema: object) {
  return validator.compile<T>(schema);
}
