import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, assertOrder, checkAnswers, verifyResult } from '../contracts/agents/index.ts';
import type { WorkOrder } from '../contracts/agents/index.ts';
import {
  acceptReviewedHead,
  closeAttempt,
  openAttempt,
  promoteCandidate,
  sealAttempt,
} from '../adapters/agents/candidate.ts';

function order(id: string, file: string): WorkOrder {
  return {
    version: 1,
    runId: 'run',
    moduleId: 'module',
    stage: 'implement',
    assignmentId: id,
    inputDigest: digest(id),
    objective: 'Build the feature',
    inputs: [{ id: 'brief', revision: 'v1', locator: 'paragraph 1' }],
    permittedTools: [],
    ownedOutputs: [file],
    expectedResult: 'Owned file',
  };
}
test('Work orders, replies and evidence use their original types, revision, locator and ownership', () => {
  const current = order('replacement', 'heading.txt');
  const result = {
    ...Object.fromEntries(
      ['version', 'runId', 'moduleId', 'stage', 'assignmentId', 'inputDigest'].map((k) => [
        k,
        current[k as keyof WorkOrder],
      ]),
    ),
    status: 'accepted',
    outputs: [{ path: 'heading.txt', content: 'heading', revision: 'r1' }],
    questions: [],
    detail: '',
    evidence: current.inputs,
    deduplicationKey: 'once',
  };
  assert.doesNotThrow(() => verifyResult(current, result));
  assert.throws(() => assertOrder({ ...current, ownedOutputs: 'heading.txt' }));
  assert.throws(() => verifyResult(current, { ...result, assignmentId: 'old' }), /Superseded/);
  assert.throws(
    () => verifyResult(current, { ...result, evidence: [{ ...current.inputs[0], revision: 'v0' }] }),
    /locator/,
  );
  assert.throws(
    () => verifyResult(current, { ...result, outputs: [{ ...result.outputs[0], path: 'other.txt' }] }),
    /ownership/,
  );
  const questions = [{ id: 'title', prompt: 'Title?', options: [{ id: 'choose', label: 'Choose me' }] }];
  assert.deepEqual(
    checkAnswers({ version: 1, answers: [{ questionId: 'title', response: 'Winter' }] }, questions),
    [{ questionId: 'title', response: 'Winter' }],
  );
  assert.throws(
    () => checkAnswers({ version: 1, answers: [{ questionId: 'title', optionId: 'stale' }] }, questions),
    /Unknown option/,
  );
  assert.throws(
    () =>
      checkAnswers(
        { version: 1, answers: [{ questionId: 'title', response: 'Winter', optionId: 'choose' }] },
        questions,
      ),
    /Invalid/,
  );
});

test('Late and unowned candidates cannot replace the accepted file; independent work survives promotion and replay', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lattice-candidates-'));
  const repo = join(directory, 'repo');
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', repo, ...args], { encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    writeFileSync(join(repo, 'initial.txt'), 'seed');
    git('add', 'initial.txt');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'initial');
    const base = git('rev-parse', 'HEAD');
    const inputs = [
      order('old', 'heading.txt'),
      order('new', 'heading.txt'),
      order('independent', 'navigation.txt'),
    ];
    const attempts = inputs.map((input) => openAttempt(repo, base, join(directory, 'attempts'), input));
    for (let i = 0; i < 3; i++)
      writeFileSync(join(attempts[i].directory, inputs[i].ownedOutputs[0]), inputs[i].assignmentId);
    const [old, replacement, independent] = attempts.map((a, i) => sealAttempt(a, inputs[i]));
    const first = promoteCandidate(attempts[1], replacement, inputs[1]);
    assert.equal(first, replacement);
    assert.throws(() => promoteCandidate(attempts[0], old, inputs[1]), /Superseded/);
    assert.throws(() => promoteCandidate(attempts[0], old, inputs[0]), /base has changed/);
    const accepted = promoteCandidate(attempts[2], independent, inputs[2]);
    assert.equal(git('show', accepted + ':heading.txt'), 'new');
    assert.equal(git('show', accepted + ':navigation.txt'), 'independent');
    assert.equal(promoteCandidate(attempts[1], replacement, inputs[1]), accepted);
    writeFileSync(join(attempts[0].directory, 'unowned.txt'), 'out of scope');
    assert.throws(() => sealAttempt(attempts[0], inputs[0]), /unowned/);
    assert.equal(git('rev-parse', 'HEAD'), base);
    const repair = order('repair', 'heading.txt');
    const repairAttempt = openAttempt(repo, accepted, join(directory, 'attempts'), repair);
    writeFileSync(join(repairAttempt.directory, 'heading.txt'), 'reviewed');
    const reviewed = sealAttempt(repairAttempt, repair);
    assert.throws(
      () => acceptReviewedHead(repo, repair.runId, accepted, reviewed, ['navigation.txt']),
      /outside/,
    );
    acceptReviewedHead(repo, repair.runId, accepted, reviewed, repair.ownedOutputs);
    acceptReviewedHead(repo, repair.runId, accepted, reviewed, repair.ownedOutputs);
    assert.equal(git('show', 'refs/lattice/accepted/' + digest(repair.runId) + ':heading.txt'), 'reviewed');
    closeAttempt(repairAttempt);
    attempts.forEach(closeAttempt);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
