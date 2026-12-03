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

A template with several modules can publish a catalog that puts Preview, Specification, and Content Types & CMS Bindings under each module. The catalog uses the real preview exports and the starter’s typed field models. Module specs excerpt the accepted revision and link to the template’s shared acceptance criteria. The build opens every declared story in Chromium and requires each module’s CMS bindings table to render. Declare design checks with a source locator, viewport and concrete CSS expectations when the build should verify Figma layout or interaction states before acceptance.

## Arrange a template in Storybook

In the proposed v1, open a story under **Templates** and choose **Arrange layout**. The story shows the actual application modules. Only CMS-managed placement instances that the adapter has verified as movable receive a handle. On SitecoreAI, bind the placement's rendering instance UID, rendering definition and concrete parent placeholder to the target layout revision. The adapter supplies the permitted destination placeholders for that rendering. An unverified placement stays in the preview with no editing controls.

The template protects the **header, footer, and their entire subtrees** from layout changes even when the CMS exposes a rendering there. Global navigation, shared chrome, and fixed template regions are likewise ineligible as move sources or drop targets. A button, image, heading, card, or React wrapper inside an editable module moves with its owning module. A child can move separately only when it has its own verified, movable CMS placement in an editable slot. Keep locked content visible so reviewers can judge the full page.

A reviewer grabs a movable placement by its handle and drags it horizontally or vertically. The canvas highlights destinations permitted by both the template and the CMS and shows an insertion marker at the precise gap under the pointer. An empty compatible column exposes a drop area.

| Gesture | Change to the template |
| --- | --- |
| Drag the last CMS-placed card to the left of the first in a row | Reorder the existing placements in the row. In a wrapping grid, the preview shows how the remaining cards reflow. A card rendered from a list field inside one module stays under that field's authoring control. |
| Drag a module above or below another in a stack | Reorder the placements in that stack. |
| Drag a promo from the left column into the right column | Move the same placement from the source slot to the selected position in the destination slot if both allow the move. A locked header, an incompatible sidebar, or dropping a container into its own descendant is ineligible. |

The composition engine supplies the template revision, stable container and placement instance IDs, allowed child types and moves, and any fixed positions or limits. A nested container exposes only its declared slots. Moving one of two instances of the same module preserves each instance's datasource, settings, and identity. Preview and delivery use the same move rules. Store the destination slot and sibling order. The template's responsive rules determine how these render when columns stack on mobile. Show the phone preview of the same draft. For SitecoreAI the adapter binds each container to its concrete placeholder on the selected layout. [Sitecore Page Builder reordering](https://doc.sitecore.com/sai/en/users/sitecoreai/build-pages/adding-components-to-a-page/swap-move-and-reorder-components-in-a-page.html)

Provide a **Move…** control for keyboard and single-click/tap use. Let the reviewer pick a valid container and position, including a left or right column, using the same rules as dragging. After a move, keep focus on the placement and announce its container and new position. Browser tests should drag a real placement sideways in a row, across allowed columns, and into an empty column. Exercise a forbidden drop, a nested slot, repeated module instances, the equivalent keyboard move, and the stacked mobile preview. Compare the rendered order and instance identities after each interaction. [WCAG guidance on dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)

**Save layout draft** sends the edited order to the connected Lattice project workspace. Store the template ID, base revision, affected container IDs, and ordered placement instance IDs. A successful save returns a draft ID and revision that a reviewer can reopen. An unavailable connection or failed save keeps the local arrangement visible and marks it unsaved. Storybook only needs access to the project's draft writer. CMS credentials stay in the delivery adapter.

The draft writer enforces the same placement and protected-region rules as the canvas and the **Move…** control. The normal build selects that exact draft revision and revalidates against current CMS inventory and the target layout before writing. Check both sides of a cross-column move together. Reject stale revisions, missing or duplicate placements, disallowed source or destination changes, and changes to fixed positions. Surface a conflict with the affected container so the reviewer can refresh and reapply the move. Apply a valid draft to the route instances named in the run's existing scope. For the pilot, verify the destination placeholder, placement order, and datasource bindings on the target page, the published Experience Edge layout, and the rendered staging route.

Acceptance includes a valid body-module move, a CMS-incompatible right column, an unbound child inside a movable module, and protected header and footer descendants. Confirm that a crafted draft trying to move a protected instance or drop into its subtree is rejected before a CMS write. Also exercise save/reopen and an intervening CMS layout change that invalidates a previously valid draft.

## Executable pilot

The generated Next.js app and Storybook share the production module and token files. A synthetic run exercises drag, keyboard and click moves, immutable drafts, exact-revision publication and an independent Chromium read of staging. Server-rendered JSON-LD derives from the same page title and language. The current adapter reports its own connected capabilities.

### Module documentation in the catalog

A catalog module can own a reviewed document with its functional sections and acceptance criteria. The catalog checks the document against the module name and the worker’s enrolled source revisions. Its Specification story presents the overview, template usage, module elements and relevant layout or style options. Acceptance Criteria groups the observable conditions and shows each verification method. The module’s Content Types & CMS Bindings story contains the field table and its native verification status. A structured template specification also has a separate acceptance criteria story and links to its modules’ field stories. Historical catalogs can still project excerpts from their accepted template specification.
