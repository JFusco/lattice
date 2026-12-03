---
topics: [module-delivery]
plans: [2026-12-03-generate-a-storybook-catalog-with-module-documentation-and-design-checks-e1b12ae374.md]
issue: 'https://github.com/jfusco/lattice/issues/25'
---

# Per-module Storybook documentation and visual checks

The [module catalog](../topics/module-delivery.md#one-storybook-per-generated-site-application) builds story groups from the starter’s existing preview exports. Module specifications retain the accepted revision and link to the applicable shared criteria. Content types and CMS bindings use the same typed field information as the fixture. The catalog verifies the generated story index, keeps the full-page view under Templates, and opens every declared story in Chromium. A failed preview or missing binding table blocks the build receipt.

A catalog can carry source-backed design checks for the built canvas. A private rehearsal exercised the emitted stories and compared computed styles at source viewport sizes, including hover, focus, and reduced motion. The check records expected and observed CSS values with each source locator.

Agent preview handoffs now require a completed Claude implementation review, assigned Figma evidence, and passing browser acceptance for the same reviewed build. The worker records the Storybook asset fingerprint with the results and checks it before issuing a link. Browser cases report the accepted criteria they exercised.

The first private gate rehearsal exposed a CLI mismatch with the pinned review helper. Lattice uses the helper’s supported model arguments and verifies the actual provider in the run receipt.

The generated field table now gives live CMS validation a dedicated column. Proposed fields show a pending validator even when incoming fixture metadata contains a validator name. The Chromium catalog test checks the value in the rendered column.
