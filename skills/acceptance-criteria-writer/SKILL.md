---
name: acceptance-criteria-writer
description: Derive atomic, testable acceptance criteria from a Lattice functional specification revision.
---

Write one observable pass condition per criterion. Name the author or visitor action, relevant condition and expected result when applicable. Assign a stable criterion ID. Link each criterion to its functional section ID and cite the section's sources. Cover every section. Preserve existing IDs for unchanged behavior when revising a module.

Group criteria by CMS authoring, rendering, interaction, accessibility, responsive behavior or empty states. Select the verification method that can actually prove each condition. Vitest covers isolated behavior, browser checks cover rendered interactions and layouts, and CMS checks cover native authoring and delivery. A verification method describes the required evidence. Only the harness records execution results.

Use the frozen functional content as the scope. If it leaves a necessary decision open, raise a question with the relevant section ID. Give a simple lookup routine complexity and cross-source reasoning or conflicting requirements complex complexity.
