---
topics: [agent-routing, module-delivery]
plans: [2026-12-03-bound-implementation-assignments-by-file-ownership-9d2eab70fb.md]
issue: 'https://github.com/jfusco/lattice/issues/23'
issues: ['https://github.com/jfusco/lattice/issues/15', 'https://github.com/jfusco/lattice/issues/23']
---

# Bounded implementation assignments

Large templates can split implementation, Storybook stories and browser-test sources into smaller work orders. Each work order has one owner per file and reads the previous accepted Git revision. The harness measures selected images from committed Git blobs before the agent runs, so image dimensions remain reproducible across worktrees. Unit-test authoring and independent review follow the assembled candidate. See [agent routing](../topics/agent-routing.md) for the task boundaries and [the runtime guide](../../docs/runtime.md#divide-a-template-into-implementation-tasks) for the run input fields.

A new run can reuse an existing specification by exact revision after checking its assigned artifact evidence and inspecting the enrolled target again. It builds its own test evidence.

Each task may explicitly select a profile from the run’s pinned configuration. The default implementation profile still applies when the task omits a selection. The worker records the configured profile and observed provider for each accepted work order.

A trial build generated properties from an older CMS SDK. An optional task check now runs the starter’s local TypeScript against the frozen lockfile before the worker seals the candidate. The worker gets the compiler diagnostics for a correction while the previous commit stays accepted.
