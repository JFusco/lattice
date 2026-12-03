---
name: graphify
description: Trace relationships in the maintained Lattice code map.
---

# Lattice code map

Use Graphify 0.9.105 from the repository root. The mapped directories are `apps/` and `packages/`. The map covers the public implementation and SQL schema. It excludes fixtures, tests, generated starter templates and private workspace content.
Open `graphify-out/graph.html` to browse the map or use `graphify query`,
`graphify explain` and `graphify path`. Verify exact behavior in source.

Install dependencies using the repository instructions. From the persistent primary
checkout, run `graphify hook install` and check `graphify hook status`. Native hooks
refresh local previews there and skip linked worktrees. Set `GRAPHIFY_SKIP_HOOK=1`
for Git operations in a standalone disposable checkout to skip Graphify previews.
Keep the repository's validation hooks active in every checkout. Keep query
memories, caches and the manifest local.

GitHub checks freshness after merges to main. The Graphify refresh workflow
publishes only the shared map artifacts through a checked pull request.
For a local code-only rebuild with the pinned extractor, run `pnpm graph:code`.
Use the separate context wiki for project rationale, decisions and history.
