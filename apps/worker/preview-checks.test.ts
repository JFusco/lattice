import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { completedClaudeReview } from '../../packages/adapters/review/index.ts';
import type { StorybookDesignCheck } from '../../packages/adapters/storybook/design-check.ts';
import { importArtifact } from '../../packages/engines/intake/index.ts';
import { createRun, writeImmutable } from '../../packages/orchestration/run.ts';
import { reviewedBuild } from './build.ts';
import { assignedFigmaEvidence, assignedSpecificationEvidence, resolveDesignEvidence } from './preview-checks.ts';

test('an agent only receives a preview receipt for the Claude-reviewed head and assigned Figma evidence', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'lattice-preview-gate-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const prior = process.env.LATTICE_HOME;
  process.env.LATTICE_HOME = home;
  t.after(() => {
    if (prior === undefined) delete process.env.LATTICE_HOME;
    else process.env.LATTICE_HOME = prior;
  });
  const module = { id: 'intro', objective: 'Build the introduction.', sourceIds: ['design'] };
  const run = await createRun('preview-checks', 'agents', { modules: [module], target: 'fixture' });
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    version: 'v1',
    nodes: { '1:2': { document: { id: '1:2', type: 'FRAME', name: 'Introduction' } } },
  }));
  const token = process.env.FIGMA_ACCESS_TOKEN;
  process.env.FIGMA_ACCESS_TOKEN = 'fixture';
  t.after(() => {
    if (token === undefined) delete process.env.FIGMA_ACCESS_TOKEN;
    else process.env.FIGMA_ACCESS_TOKEN = token;
  });
  const design = await importArtifact(run.id, 'https://www.figma.com/design/test?node-id=1-2', { id: 'design' });
  const source = { id: design.id, revision: design.revision, locator: design.evidence[0].locator };
  const check: StorybookDesignCheck = {
    story: 'templates-intro--preview', source, viewport: { width: 1280, height: 800 },
    selector: 'h1', css: { 'font-size': '42px' },
  };
  assert.deepEqual(await assignedSpecificationEvidence(run, module, [source]), [{ ...source, label: design.label, url: design.source }]);
  assert.deepEqual(await assignedSpecificationEvidence(run, module, [{ ...source, revision: 'stale' }]), []);
  assert.deepEqual(await assignedSpecificationEvidence(run, { ...module, sourceIds: ['other'] }, [source]), []);
  const sources = await assignedFigmaEvidence(run, module, [source]);
  assert.equal(resolveDesignEvidence([check], sources)[0].locator, 'test@v1#1:2');
  assert.throws(() => resolveDesignEvidence([], sources), /require design checks/);
  assert.throws(() => resolveDesignEvidence([{ ...check, source: { ...source, revision: 'other' } }], sources),
    /stale or unassigned/);
  assert.deepEqual(await assignedFigmaEvidence(run, module, []), []);

  const reviewer = { provider: 'claude', observed: { model: 'claude-opus-5-5' } };
  const fingerprint = 'a'.repeat(64);
  const claude = completedClaudeReview({ ledger: [{ stage: 'review', agent: reviewer }] }, fingerprint);
  assert.throws(() => completedClaudeReview({ ledger: [
    { stage: 'review', agent: reviewer }, { stage: 'recheck', agent: { provider: 'codex' } },
  ] }, fingerprint), /every review and recheck/);

  const build = { runId: run.id, target: run.target, commit: '1'.repeat(40), buildId: 'build-1' };
  const receipt = join(home, 'runs', run.id, 'reviewed-build.json');
  await mkdir(join(receipt, '..'), { recursive: true });
  await writeImmutable(receipt, build);
  assert.equal(await reviewedBuild(run), null);
  const checked = {
    ...build,
    previewChecks: {
      commit: build.commit, claude, storybookFingerprint: fingerprint, specification: 'rev-1',
      figma: [{ ...check, status: 'passed', observed: check.css }],
      browser: { files: ['tests/intro.browser.mjs'], passed: 1, results: [], renderedStories: [check.story] },
    },
  };
  await rm(receipt);
  await writeImmutable(receipt, { ...checked, commit: '2'.repeat(40) });
  assert.equal(await reviewedBuild(run), null);
  await rm(receipt);
  await writeImmutable(receipt, checked);
  assert.deepEqual(await reviewedBuild(run), checked);
});
