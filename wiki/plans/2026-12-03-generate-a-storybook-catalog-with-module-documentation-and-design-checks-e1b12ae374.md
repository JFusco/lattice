---
status: "implemented"
executed: true
evidence: ["packages/adapters/storybook/catalog.test.ts", "https://github.com/JFusco/lattice/issues/25"]
source_tool: "repository"
source: "/tmp/lattice-module-catalog-plan-20261203.md"
topics: ["module-delivery"]
digest: "e1b12ae3743fa6b09895d724d3e2b5f741b7257e0cc389a2197b196b8a08cb02"
---

# Generate a Storybook catalog with module documentation and design checks

1. Reuse existing story exports and typed content models. Generate named module folders with a preview, scoped specification and binding table, plus the full template specification.
2. Render readable checks and shared acceptance criteria from the recorded revision. Preserve the default starter’s existing integration when a catalog is absent.
3. Let a catalog include evidence-linked browser checks at exact viewports and in hover, focus or reduced-motion states. Compare computed styles in the built canvas and record observed values with the build.
4. Check the emitted story index and exercise the actual canvas. Reject invalid catalog IDs or excerpts and retain the prior preview when verification fails.
