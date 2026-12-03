import { createHash } from 'node:crypto';
import { compileContract } from '../validate.ts';

export type Evidence = { id: string; revision: string; locator: string };
export type Output = { path: string; revision: string; content: string };
export type Question = { id: string; prompt: string; complexity?: 'routine' | 'complex'; options: { id: string; label: string }[] };
export type Answer = { questionId: string; optionId?: string; response?: string };
export type Profile = { runner: 'claude-code' | 'codex'; model: string; effort: string; fallback?: string };
export type WorkOrder = {
  version: 1;
  runId: string;
  moduleId: string;
  stage: string;
  assignmentId: string;
  objective: string;
  inputDigest: string;
  inputs: Evidence[];
  permittedTools: string[];
  ownedOutputs: string[];
  expectedResult: string;
};
export type WorkerResult = Pick<
  WorkOrder,
  'version' | 'runId' | 'moduleId' | 'stage' | 'assignmentId' | 'inputDigest'
> & {
  status: 'accepted' | 'ask-peer' | 'ask-human' | 'blocked';
  deduplicationKey: string;
  outputs: Output[];
  evidence: Evidence[];
  questions: Question[];
  detail: string;
};

export function digest(value: unknown): string {
  function canonical(input: unknown): unknown {
    if (Array.isArray(input)) return input.map(canonical);
    if (!input || typeof input !== 'object') return input;
    return Object.fromEntries(
      Object.keys(input)
        .sort()
        .map((key) => [key, canonical((input as Record<string, unknown>)[key])]),
    );
  }
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}

const text = { type: 'string', minLength: 1, maxLength: 100000 };
const id = { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$' };
const hash = { type: 'string', pattern: '^[0-9a-f]{64}$' };
const list = (items: object) => ({ type: 'array', items, maxItems: 1000 });
function object(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const evidenceItem = object({ id, revision: text, locator: text });
const identity = {
  version: { const: 1 },
  runId: id,
  moduleId: id,
  stage: id,
  assignmentId: id,
  inputDigest: hash,
};
const question = object({ id, prompt: text, options: list(object({ id, label: text })) });
export const resultSchema = object({
  ...identity,
  status: { enum: ['accepted', 'ask-peer', 'ask-human', 'blocked'] },
  deduplicationKey: text,
  outputs: list(object({ path: text, revision: text, content: text })),
  evidence: list(evidenceItem),
  questions: { ...list({ anyOf: [question, object({ ...question.properties, complexity: { enum: ['routine', 'complex'] } })] }), maxItems: 3 },
  detail: { type: 'string', maxLength: 8000 },
});
const workOrder = compileContract(
  object({
    ...identity,
    objective: text,
    inputs: list(evidenceItem),
    permittedTools: list(text),
    ownedOutputs: { ...list(text), minItems: 1, uniqueItems: true },
    expectedResult: text,
  }),
);
const result = compileContract(resultSchema);
const reply = compileContract({
  ...object({
    origin: { enum: ['developer', 'synthetic-fixture'] },
    version: { const: 1 },
    answers: {
      ...list({
        oneOf: [object({ questionId: id, optionId: id }), object({ questionId: id, response: text })],
      }),
      minItems: 1,
      maxItems: 3,
    },
  }),
  required: ['version', 'answers'],
});

export function answerOrigin(payload: unknown): 'developer' | 'synthetic-fixture' {
  return (payload as { origin?: 'synthetic-fixture' }).origin === 'synthetic-fixture'
    ? 'synthetic-fixture'
    : 'developer';
}

export function assertOrder(value: unknown): asserts value is WorkOrder {
  if (!workOrder(value)) throw new Error('Invalid v1 work order: ' + JSON.stringify(workOrder.errors));
}
export function assertResult(value: unknown): asserts value is WorkerResult {
  if (!result(value)) throw new Error('Invalid v1 worker result: ' + JSON.stringify(result.errors));
}
export function checkAnswers(value: unknown, pending: Question[]): Answer[] {
  if (!reply(value)) throw new Error('Invalid v1 answer: ' + JSON.stringify(reply.errors));
  const { answers } = value as { answers: Answer[] };
  if (answers.length !== pending.length) throw new Error('Answer every pending question once');
  return pending.map((question) => {
    const matches = answers.filter((answer) => answer.questionId === question.id);
    if (matches.length !== 1) throw new Error('Missing or repeated answer: ' + question.id);
    const answer = matches[0];
    if ('optionId' in answer && !question.options.some((option) => option.id === answer.optionId))
      throw new Error('Unknown option for ' + question.id);
    if ('response' in answer && !answer.response?.trim()) throw new Error('Empty answer for ' + question.id);
    return answer;
  });
}

export function verifyResult(order: WorkOrder, value: unknown): WorkerResult {
  assertOrder(order);
  assertResult(value);
  for (const key of ['runId', 'moduleId', 'assignmentId', 'stage', 'inputDigest'] as const) {
    if (order[key] !== value[key]) throw new Error('Superseded or mismatched worker result: ' + key);
  }
  for (const item of value.evidence) {
    if (
      !order.inputs.some(
        (input) => input.id === item.id && input.revision === item.revision && input.locator === item.locator,
      )
    )
      throw new Error('Evidence locator outside the assignment inputs');
  }
  if (value.outputs.some((output) => !order.ownedOutputs.includes(output.path)))
    throw new Error('Output outside assignment ownership');
  if (value.status === 'accepted') {
    if (
      value.questions.length ||
      value.outputs.length !== order.ownedOutputs.length ||
      new Set(value.outputs.map((o) => o.path)).size !== value.outputs.length
    )
      throw new Error('Accepted result must supply each owned output once');
    if (order.inputs.length && !value.evidence.length) throw new Error('Accepted result is missing evidence');
  }
  if (value.status === 'ask-human' || value.status === 'ask-peer') {
    if (!value.questions.length || new Set(value.questions.map((q) => q.id)).size !== value.questions.length)
      throw new Error('Specify distinct questions');
    for (const q of value.questions) {
      if (new Set(q.options.map((o) => o.id)).size !== q.options.length)
        throw new Error('Question options must have distinct IDs');
    }
  }
  return value;
}
