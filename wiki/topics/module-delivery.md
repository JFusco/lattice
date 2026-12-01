# Module delivery and Storybook

Lattice will own its site-building workflow, contracts and validators. Each generated site owns its application code, Storybook and deployment. The CMS and deployment adapters are the only writers to their respective external systems. The following describes the proposed implementation.

## How a module gets built

1. **Gather evidence.** Connect the selected material to the site, page, and module. Inspect the target's native fields, layouts, existing renderings, and starter code before deciding what the module requires. Preserve the source references and inventory revision.
2. **Write a module spec.** Record its purpose, visual states, responsive layout, content and authoring behavior, applicable accessibility interactions, dependencies, and observable acceptance criteria. For each part, identify an existing primitive or component to reuse, an existing implementation to extend, or a new responsibility. Ask questions during this step. [Artifact intake and open questions](./artifacts-and-questions.md)
3. **Resolve the contracts.** Use exact published versions of `ui-design-brain` for pattern names and contextual aliases, `accessibility-standards` for applicable interaction and evidence requirements, and `cms-field-vocabulary` for native fields on the selected product and surface. Record the selected IDs and package versions. The site's own design tokens, component inventory, and actual CMS capabilities determine which selections apply. [UI patterns](https://github.com/JFusco/ui-design-brain) · [Accessibility contracts](https://github.com/JFusco/accessibility-standards) · [CMS field vocabulary](https://github.com/JFusco/cms-field-vocabulary)
4. **Issue a scoped assignment.** The driver gives the worker the accepted spec revision, source references, existing code to reuse, files it owns, and expected artifacts. The worker can discuss questions and propose scope changes. Engineers should be able to trace a requirement to a story, test, or CMS check.
5. **Implement in the target application.** Write the production component, styles, native field bindings, fixtures, and Storybook stories with their browser tests. A Sitecore adapter supplies editable field wrappers, datasource and placeholder rules, and preview requirements. Vendor rules live behind the adapter. Shared components render both the site and its stories.
6. **Add focused unit tests after implementation.** Select targets from the actual new or changed modules. Use the starter's configured test runner. Test a meaningful transformation, rendering decision, or cleanup behavior where a regression would be observable. Leave browser interactions in their story tests. If a faithful acceptance test exposes a product defect, repair the implementation.
7. **Review, deliver and read back.** Review the exact diff and test results independently, return actionable findings for repair, and rerun affected checks. Deploy through the target starter's pipeline. On SitecoreAI, demonstrate a real Page Builder edit and verify the published value and layout on Experience Edge and the staging URL. Record the environment, locale, item, build and publication evidence.

## One Storybook per generated site application

Create or extend the starter's local `.storybook/` configuration. Load the production CSS, selected viewport sizes, and real application modules. Discover colocated stories and documentation. Include docs, accessibility and Vitest browser integration, and run the stories in Chromium through Playwright.

| Sidebar section | What belongs there |
| --- | --- |
| Project guide and source evidence | The site brief, source references and evidence gaps visible to this project's reviewers. |
| Styleguide | The site's actual color, type and spacing tokens, with source provenance and visual specimens. |
| Primitives | Reusable controls and their own states, such as a button with keyboard focus. |
| Components | Reusable combinations of primitives, such as a filter group or result card. |
| Modules | Editor-placeable page sections, such as a directory search, with native-shaped fixtures and meaningful states. |
| Templates | Page-family compositions and representative routes showing real modules together at the supplied viewport sizes. |

Generate required story subjects from the accepted spec. A section overview supplies orientation. Coverage requires a populated story for the required subject, and browser behavior requires an executed assertion. For a directory, the primitive can own the button focus state, the filter group can own keyboard selection, the directory module can own filtering and empty results, and the template can expose alignment problems with adjacent sections. Track visual comparison, browser results, and connected CMS read-back as distinct evidence.
