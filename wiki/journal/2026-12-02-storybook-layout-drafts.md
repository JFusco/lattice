---
topics: [module-delivery]
plans: [2026-12-02-design-storybook-template-layout-drafts-5cbf7fa9ce.md]
issue: 'https://github.com/jfusco/lattice/issues/1'
issues: ['https://github.com/jfusco/lattice/issues/1']
---

# Template layout drafts in Storybook

Recorded the v1 design for [arranging a template](../topics/module-delivery.md#arrange-a-template-in-storybook). Reviewers can drag placements across a row, up or down a stack, or between compatible columns and save a revisioned draft for the normal Lattice build. The design covers responsive reflow, accessible controls, instance identity, stale-draft detection, and connected CMS acceptance. The Storybook editor and its runtime tests are planned.

Confirmed the edit boundary: only verified CMS component or module placements can move. Header, footer, shared chrome, and their contents stay fixed. The draft writer and delivery adapter enforce the same restrictions as the displayed handles.
