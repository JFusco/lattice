# Lattice

Lattice builds editable CMS sites from design and content artifacts. Its CLI and PostgreSQL-backed worker coordinate source intake, module specifications, agent implementation, Storybook review, and delivery verification. SitecoreAI is the first connected pilot. Contentstack and Optimizely SaaS use the shared provider contract.

Start with the [runtime guide](docs/runtime.md) for target enrollment, private storage, frontend standards and build commands. Run `pnpm lattice demo --carousel --serve` to open a generated site with an optional Motion and Embla gallery. The synthetic CMS exercises layout and delivery locally. Live CMS capabilities are reported separately by the target adapter.

- [Artifact intake and open questions](wiki/topics/artifacts-and-questions.md) covers formats, source evidence, direct worker conversations, and human decisions.
- [Module delivery and Storybook](wiki/topics/module-delivery.md) covers design tokens, shared UI, page sections, testing and CMS acceptance.
- [Agent roles and model selection](wiki/topics/agent-routing.md) explains the proposed Claude and Codex roles and the [phase profile](config/agent-phases.json).

The [context wiki](wiki/INDEX.md) holds the project history. Run `pnpm install --frozen-lockfile` to activate local hooks, `pnpm wiki:check` to validate the wiki, and `node scripts/wiki/serve-graph.cjs` to view its graph.
