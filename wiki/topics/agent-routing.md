# Agent roles and model selection

The [phase profile](../../config/agent-phases.json) pins a runner, model and effort for model-assisted work. The DBOS worker records the resolved configuration when it creates a run.

Codex chat is the pilot entry point. A Lattice agent adapter invokes Claude Code for Anthropic workers and Codex for OpenAI workers. Each runner translates the selected profile into its own model and effort settings. At run creation, save the resolved profile and its digest. On resume use that snapshot. Record what was requested and which settings the provider actually reported. A worker can retry a blocked assignment with its frozen profile. The independent review helper can select its recorded fallback for eligible provider failures. [Claude model IDs](https://platform.claude.com/docs/en/models/overview) · [Claude Code model configuration](https://code.claude.com/docs/en/model-config)

| Work | Authority and expected output |
| --- | --- |
| Coordination | Codex dispatches ready work, presents human questions, and routes failures. A deterministic workflow records accepted inputs, dependencies and delivery progress. |
| Source interpretation and CMS inspection | Claude can inspect the supplied materials and a read-only connection to the named CMS. Return observations with source locators, environment, locale and native IDs. |
| Specification and implementation | Claude writes the module spec, then implements the accepted revision, including production code, stories and browser tests, in the assigned workspace. |
| Unit-test authoring | Codex writes focused tests from the accepted module and implemented behavior. |
| Independent implementation review | A fresh Claude reviewer checks the diff, acceptance criteria and evidence. Codex adjudicates findings, a separate Claude session applies authorized repairs, and the reviewer rechecks the resulting revision. The helper records its actual provider and check results. |
| Repair | Return accepted findings to the implementation worker. Independent review covers the repaired revision. |
| Validation and external writes | Schema validation, test execution, adapter writes, publishing and delivery read-back run through deterministic engines. They require no model or effort pin. |

Workers have a direct module discussion channel as described in [artifact intake and open questions](./artifacts-and-questions.md). Peer advice travels with its provenance. A write permission is local to the worker's assigned workspace or the authorized adapter.

For a large template, divide implementation into an ordered list of tasks with disjoint exact file ownership. Each task reads its predecessors' accepted Git commit, specified source paths and measured dimensions of committed assets. Keep the same accepted specification across tasks. On a new run, the worker can carry forward an exact specification revision after checking the target and source evidence again. Unit-test authoring and independent review follow the assembled candidate.

Use DBOS and PostgreSQL to checkpoint execution and wait for assignments or human answers. Record an operation key before an external write. If the provider commits but the response is lost, reconcile the target before retrying. Start with the local host bridge. Introduce A2A at the boundary of an independently deployed worker that needs protocol-level task exchange. [DBOS workflow guarantees](https://docs.dbos.dev/typescript/tutorials/workflow-tutorial) · [A2A specification](https://a2a-protocol.org/v1.0.0/specification/)

## Pinned review roles

The implementation reviewer and repair writer use separate Claude sessions. Codex adjudicates findings and authors focused Vitest cases after implementation. The commit that matches the terminal review is the input to both builds.
