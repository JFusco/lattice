---
topics: [module-delivery]
issue: 'https://github.com/jfusco/lattice/issues/21'
---

# Stable drag preview in Storybook

Removed the spacers between placements from the [layout editor](../topics/module-delivery.md#arrange-a-template-in-storybook). The drag preview identifies the moving placement by name. The canvas overlays an insertion marker at the hovered valid destination and updates the draft on drop.

The synthetic Storybook browser test checks unchanged geometry during a drag, horizontal row and responsive stack reordering, cancellation, a blocked drop in the header, and a move into an empty column. Saving and reopening drafts and moving by keyboard use the existing composition rules.
