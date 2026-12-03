export const frontendRequirements = {
  stack:
    'React, Next.js App Router and Tailwind CSS v4. Inspect the enrolled starter and use its supported SDK, registry and cache behavior.',
  structure:
    'Keep route entrypoints thin. Colocate each module with its field adapter, production view, interactive islands, stories and tests. Separate data fetching, field mapping and rendering when each has independent behavior. Discover existing owners before extracting shared code.',
  rendering:
    'Use Server Components for data access and static content. Mark the smallest interactive boundary with use client and pass serializable props. Preserve the CMS editable field wrappers in editing mode. Keep private CMS access on the server.',
  tokens:
    'Import shared breakpoint, spacing, typography, primitive color and semantic alias files from the theme entry. Derive responsive tiers from design evidence. Use semantic tokens in modules and complete Tailwind class names for variant maps. Import the same theme in Storybook.',
  performance:
    'Identify the likely LCP element. Reserve image dimensions and supply responsive sizes. Prioritize only the actual LCP asset. Avoid sequential independent fetches. Inspect client bundle and hydration boundaries and demonstrate any claimed performance improvement on the built route.',
  accessibility:
    'Use native controls, meaningful headings, programmatic names, visible focus and equivalent keyboard and pointer actions. Verify reading order, focus restoration, announcements, alternative text, contrast and reduced motion where applicable.',
  designEvidence:
    'Record the source node or artifact locator and viewport for design-critical layout, assets, typography and semantic token values. Inspect source component variants for hover and focus separately from the default page frame. Verify the concrete styles and interaction states in the built stories at the source widths. Record the observed values and exact candidate. Report font or interaction evidence that is unavailable.',
  motion:
    'Treat a designer-provided Make code export as motion evidence. Capture the trigger, initial and final states, property, duration, easing, interruption and reduced-motion behavior. Preserve separate desktop/mobile references and compare the built interaction to the referenced revision. Use the starter’s existing Motion (motion/react) and Embla Carousel implementation. Pins in the reference starter are motion 12.23.24, embla-carousel-react 8.6.0 and embla-carousel-auto-scroll 8.6.0. Include autoplay only when the accepted spec requires it.',
  structuredData:
    'Emit page-owned JSON-LD from verified visible CMS fields and canonical URLs when known. Serialize safely in the Next server page. Test that parsed JSON-LD matches visible content and that markup from a CMS field cannot terminate the script.',
  tests:
    'After implementation map each acceptance criterion to Vitest unit, browser or connected evidence. Name each assertion with the stable criterion ID. Test observable outputs and meaningful negative branches with native-shaped fixtures. Mock external boundaries only and restore mocks. Record actual commands, build, executed test names and outcomes. A skipped or zero-test run cannot pass. Exercise responsive layout, focus, dragging and rendering in a browser.',
};
