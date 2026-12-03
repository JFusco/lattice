import { listArtifacts } from '../../packages/engines/intake/index.ts';
import { documentSourceLink } from '../../packages/adapters/storybook/module-document.ts';
import type { StorybookDesignCheck } from '../../packages/adapters/storybook/design-check.ts';
import type { ClaudeReview } from '../../packages/adapters/review/index.ts';
import type { Evidence } from '../../packages/contracts/agents/index.ts';
import type { ModuleInput, Run } from '../../packages/orchestration/run.ts';

export type PreviewChecks = {
  commit: string;
  claude: ClaudeReview;
  storybookFingerprint: string;
  specification: string;
  figma: (StorybookDesignCheck & { status: 'passed' | 'failed'; observed: Record<string, string> })[];
  browser: { files: readonly string[]; passed: number; renderedStories: string[]; results: { criterionId: string; title: string }[] };
};

async function currentEvidence(run: Run, module: ModuleInput, inputs: readonly Evidence[], figmaOnly: boolean) {
  const assigned = new Set(inputs.map(({ id, revision, locator }) => JSON.stringify([id, revision, locator])));
  return (await listArtifacts(run.id)).flatMap(({ id, source, label, revision, status, evidence }) => {
    if (status === 'unavailable' || (module.sourceIds && !module.sourceIds.includes(id))) return [];
    if (figmaOnly) {
      const url = URL.canParse(source) ? new URL(source) : null;
      if (status !== 'extracted' || url?.protocol !== 'https:' || !['figma.com', 'www.figma.com'].includes(url.hostname) ||
          !/^\/(design|file|make)\//.test(url.pathname)) return [];
    }
    return evidence.flatMap(({ locator, text }) =>
      (!figmaOnly || !locator.startsWith('sample:')) && assigned.has(JSON.stringify([id, revision, locator]))
        ? [{ id, revision, locator, text, label, source }] : []);
  });
}

export function assignedFigmaEvidence(run: Run, module: ModuleInput, inputs: readonly Evidence[]) {
  return currentEvidence(run, module, inputs, true).then(rows => rows.map(({ id, revision, locator, text }) => ({ id, revision, locator, text })));
}

export async function assignedSpecificationEvidence(run: Run, module: ModuleInput, inputs: readonly Evidence[]) {
  return (await currentEvidence(run, module, inputs, false)).map(({ id, revision, locator, label, source }) => {
    const url = documentSourceLink(source);
    return { id, revision, locator, label, ...(url && { url }) };
  });
}

export function resolveDesignEvidence(checks: readonly StorybookDesignCheck[], sources: readonly (Evidence & { text: string })[]) {
  if (!checks.length) throw new Error('Agent previews require design checks grounded in an imported Figma revision');
  return checks.map(({ source }) => {
    const match = sources.find(({ id, revision, locator }) =>
      id === source.id && revision === source.revision && locator === source.locator);
    if (!match)
      throw new Error('Design check cites missing, stale or unassigned Figma evidence: ' + source.id + ' ' + source.locator);
    return match;
  });
}

export function hasPreviewChecks(build: { commit: string; previewChecks?: PreviewChecks }) {
  const checks = build.previewChecks;
  return checks?.commit === build.commit &&
    checks.claude?.provider === 'claude' &&
    checks.claude.model === 'claude-opus-5-5' &&
    /^[a-f0-9]{64}$/.test(checks.claude.fingerprint) &&
    /^[a-f0-9]{64}$/.test(checks.storybookFingerprint) &&
    Boolean(checks.specification && checks.figma?.length && checks.figma.every(({ status }) => status === 'passed') &&
      checks.browser?.passed > 0 && checks.browser.files?.length && checks.browser.renderedStories?.length && Array.isArray(checks.browser.results));
}
