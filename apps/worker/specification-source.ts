import type { Evidence } from '../../packages/contracts/agents/index.ts';
import { inspectConnection } from '../../packages/adapters/cms/registry.ts';
import { publishSpecification, readSpecification, validateSpecification } from '../../packages/engines/specification/index.ts';
import { loadRun } from '../../packages/orchestration/run.ts';
import type { ModuleInput, Run } from '../../packages/orchestration/run.ts';

export async function acceptSpecification(run: Run, module: ModuleInput, inputs: Evidence[], value: unknown, revision?: string) {
  const body = await validateSpecification(run.id, value);
  for (const requirement of body.requirements)
    for (const ref of requirement.evidence)
      if (!inputs.some((item) => item.id === ref.artifactId && item.revision === ref.revision && item.locator === ref.locator))
        throw new Error('Specification cites evidence outside the assigned inputs');
  return { body, record: await publishSpecification(run.id, module.id, body, revision) };
}

export async function reuseSpecification(run: Run, module: ModuleInput, inputs: Evidence[]) {
  const source = module.specificationSource!;
  const origin = await loadRun(source.runId);
  if (origin.target !== run.target || !origin.modules.some((m) => m.id === source.moduleId))
    throw new Error('Specification source must name a module on the same target');
  const old = await readSpecification(origin.id, source.moduleId, source.revision);
  const inspection = await inspectConnection(run.target);
  const accepted = await acceptSpecification(run, module, inputs, old.body, old.revision);
  return { ...accepted, inspection };
}
