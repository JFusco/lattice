# Lattice

Lattice is a site builder in development. Its first milestone takes a set of supplied artifacts through specification, implementation, and verified delivery to a SitecoreAI sandbox.

- [Artifact intake and open questions](wiki/topics/artifacts-and-questions.md) covers formats, source evidence, direct worker conversations, and human decisions.
- [Module delivery and Storybook](wiki/topics/module-delivery.md) covers design tokens, shared UI, page sections, testing and CMS acceptance.
- [Agent roles and model selection](wiki/topics/agent-routing.md) explains the proposed Claude and Codex roles and the [phase profile](config/agent-phases.json).

The [context wiki](wiki/INDEX.md) holds the project history. Run `pnpm install --frozen-lockfile` to activate local hooks, `pnpm wiki:check` to validate the wiki, and `node scripts/wiki/serve-graph.cjs` to view its graph.
