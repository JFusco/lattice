# Builder runtime

## Run the synthetic pilot

Run `pnpm lattice demo` to generate a private starter, build Next.js and Storybook from a Git commit, execute Vitest, arrange a verified fixture placement in Chromium and read back the published synthetic result. The output includes a JSON receipt, test logs and a screenshot. Add `--carousel` to generate and exercise the optional Motion and Embla gallery. Use `--output /absolute/private/path` for a chosen destination or `--serve` to inspect the built site. Use `pnpm lattice starter create /absolute/private/path [--carousel]` to generate the starter alone.

## Start the worker

Use Node 24.14 or later and pnpm 10.33. Install dependencies with `pnpm install --frozen-lockfile`. The CLI runs through `pnpm lattice`. Set `LATTICE_HOME` to an absolute private directory outside the public checkout when overriding the default `~/.lattice`.

Point `DBOS_SYSTEM_DATABASE_URL` to the private PostgreSQL database used by every CLI and worker for this project. The role needs permission to create the DBOS and Lattice tables. For a local disposable database, set `LATTICE_POSTGRES_PASSWORD` and run `docker compose up -d --wait postgres`. Use the same URL-encoded password in the connection URL. Run `pnpm lattice run worker` in a separate terminal. Both the CLI and the worker require access to the same private worktree/build storage for code delivery.

```sh
pnpm lattice target providers
pnpm lattice target connect synthetic --synthetic
pnpm lattice target test synthetic
pnpm lattice run create --id first-build --synthetic
pnpm lattice artifact import first-build ./brief.md --id brief
pnpm lattice run scope first-build
# Use the printed digest to approve the scope.
pnpm lattice run approve first-build --scope-digest "$SCOPE_DIGEST"
pnpm lattice run start first-build
pnpm lattice run resume first-build
```

The synthetic workflow exercises a pending human question. Resume returns its full answer command and the expected question IDs. Run that command with the developer’s actual reply on stdin. A new shell can resume the same build. A real agent run uses `--input <private-build.json>` with the target name, module IDs, objectives, source IDs, private starter repository and base commit, owned implementation and test files, and authorized check commands. Install the pinned review helper with `sh scripts/setup-review.sh` and official frontend skills with `pnpm lattice skills sync` before dispatching model work. Start from a starter with a committed lockfile and configured Next.js, Storybook and Vitest commands.

### Divide a template into implementation tasks

Add `implementationTasks` to the module when its production code and stories need separate assignments. Each task has an `id`, `objective`, and `outputs`. The tasks run in array order. Together their outputs must cover the module’s `implementation` list exactly once. Each task can provide `readPaths` for source files and `assetPaths` for tracked images under `public/`. Lattice supplies the images’ intrinsic dimensions and Git blob IDs from the task’s input commit.

Each task uses the implementation phase profile unless its optional `profile` names another profile configured at enrollment. `run status` shows the active task and completed agent executions. Each worker reads the previous accepted commit and writes only its assigned files. Code and browser-test source complete before the separate Vitest author runs. Independent review and the build check cover the assembled revision.

Set `typecheck` on a task whose worktree should compile before promotion. Lattice installs the frozen starter dependencies and checks the actual local TypeScript and CMS SDK types. A compiler failure leaves the previous commit accepted and sends the diagnostics to the same worker for one correction.

To carry an existing specification into a new run, provide `specificationSource` with its `runId`, `moduleId` and full `revision`. Import the same artifact revisions and evidence locators into the new run. Lattice checks the target name, inspects that target for the new run, and validates the stored specification against its new run inputs before handing it to a worker.

## Records and recovery

PostgreSQL holds DBOS execution state and, with a configured database, imported original bytes, source revisions and extracted evidence, functional specs, acceptance criteria, layout draft selections and phase telemetry. The `lattice` schema separates application records from DBOS internals. A spec revision identifies the precise requirements and artifact versions it used. Test evidence includes the criterion ID, test title, lane and code commit. Unknown provider usage stays unreported.

```sh
pnpm lattice artifact list first-build
pnpm lattice spec show first-build feature
pnpm lattice run telemetry first-build
pnpm lattice run acceptance first-build "$GIT_COMMIT"
pnpm lattice artifact export-original first-build brief "$REVISION" ./restored-brief.md
```

An offline artifact import without a database writes a private file record. Set the database URL consistently before importing into a worker run. Keychain and environment credential values remain outside the database. Git is authoritative for source. Keep private build outputs, enrolled connection configuration, worker skill caches and external review artifacts available across process restarts. Back up PostgreSQL and persistent workspace storage together. The local worker and draft server are intended for a trusted private environment.

## Build, arrange and verify

The delivery worker verifies the reviewed source commit, builds the application and Storybook, then opens a private session for an approved layout. Use `run arrange <id>`, open the session, move a bound instance, save and explicitly select a draft revision. Use `run deliver <id>` for delivery. Staging verification reads the built route independently. Provider inspection reports unsupported writes during target qualification.

The synthetic fixture can exercise native-shaped fields, cross-column moves, publication races and stale output locally. Read the actual verification receipt for the target, data source, build and rendered result. Connected delivery requires enrollment and capability proof for the selected environment.

## Frontend and test contracts

Lattice reads the pinned module-catalog package, CMS Field Vocabulary, UI Design Brain, accessibility standards and upstream Vercel skills. Run `lattice spec catalog <run>` to inspect the shared module definitions and alias conditions. The field vocabulary supplies the SDK renderer, value path, null behavior and constraints for each supported operation. The engine pins skill revisions and verifies downloaded Git blobs. Design aliases can describe multiple patterns. `lattice spec map <run> <term>` returns applicable naming evidence and matching renderings from the captured inventory. New runs load [the shared catalog](https://github.com/JFusco/module-catalog) automatically. The older `spec import-vocabulary` command preserves source evidence for existing pilot workspaces. A store-locator name, for example, finds a location-finder candidate. Reuse requires observed location-query and location-results capabilities in the captured inventory. Use `lattice spec accessibility <run> <contract-id>` for the applicable accessibility requirements.

Keep App Router route files thin. Fetch content on the server and isolate interactive work in the smallest client component. Colocate data mapping, rendering, stories and tests by feature. The app and Storybook consume the same Tailwind theme, with breakpoints, spacing, typography, primitive colors and semantic aliases in separate files. Use the native field wrappers for editability. Generate page-owned JSON-LD from visible content and inspect the script in server-rendered HTML.

Write browser assertions alongside the production component and its stories. After implementation, use Vitest for state, field transformation and conditional rendering behavior. Give each criterion an ID and declare its applicable evidence lanes. Passing test evidence requires an executed assertion for that ID against the reviewed commit. Layout, focus, pointer movement, SSR output, and published CMS values have their own checks.

In a reviewed private Storybook build, open **Modules → <module name> → Specification**. This entry shows the functional spec, editable field names, checks, acceptance criteria and their verification methods for the exact spec revision used by the build. Name the module story group `Modules/<spec name>` to put the examples and the specification together in the sidebar. Include the module story in the run's owned implementation files and point Storybook's story glob at sibling `.stories.tsx` files. PostgreSQL holds the full spec and original evidence references. The generated Storybook shows a read-only view and belongs in the private review workspace. Use `lattice run acceptance <run> <commit>` to read recorded test outcomes.

[Next.js Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) · [Next.js JSON-LD](https://nextjs.org/docs/app/guides/json-ld) · [Vercel React skills](https://github.com/vercel-labs/agent-skills) · [Vitest](https://vitest.dev/guide/)

For field-level authoring guidance, add an optional `authoring` object with `source` (`starter-contract`, `functional-specification`, or `proposed`), `type`, `required`, and `recommendedMaxCharacters`. The last three values are optional. Use visible-character recommendations for written copy and omit the count for images or references. Storybook displays the provenance and marks an unspecified requirement as pending. Confirm live validation separately in the connected target.

For a template with multiple module examples, set the module input’s `storybookCatalog` to the path of a JSON catalog committed in the reviewed starter. The catalog declares named exports for examples and module previews, selects each module’s checks and criteria from the accepted specification revision, and points to the starter’s typed binding registry. The worker generates Preview, Specification, and Content Types & CMS Bindings under each module. Styleguide, Primitives, and Components can use their own names. The template retains the full-page preview and shared acceptance criteria. Lattice checks the generated story index and opens every declared story in Chromium before accepting the build. It also checks that each CMS bindings story renders its field table. Install Chromium with `pnpm --filter @lattice/storybook exec playwright install chromium` before running the local verification suite.

For Figma work, preserve the viewport and the source node for each verified visual requirement. Collect the interactive variants separately from the default page frame. An agent build requires catalog `designChecks`, each with a story ID, viewport, source locator and expected CSS values. The worker measures the built canvas, supports hover, focus, and reduced-motion cases, and rejects a mismatch before recording the build. Keep repeated values in shared semantic tokens and check that the installed starter supplies the fonts and assets called for by the design.

Agent builds require a `storybookCatalog` and owned `browserTests` in the module input. Browser files use Node's test runner, Playwright, and the provided `LATTICE_STORYBOOK_URL` and `LATTICE_APP_URL`. Include the specification's browser criterion IDs in test titles. Import the Figma design or Make link and cite the assigned artifact ID, revision, and locator in each catalog check. The worker requires a completed Claude Opus 5.5 implementation review, passes every declared story and Figma check in Chromium, and runs browser acceptance against the same built Storybook and Next app. It records the exact Git head, artifact fingerprint and results before allowing `lattice run arrange` to issue a link. Enroll and run a checked build for previews created before these requirements.

## Designer motion references

In Figma Make, open **Files → File actions → Download code**. Import the ZIP or an exported project directory with `lattice artifact import <run> <path> --id <module-motion>`. The reader records file and line locations for animation triggers, transitions, spring parameters, durations and reduced-motion branches. It reads source as data. Use a separate stable ID for each desktop or mobile reference. Set `--viewport mobile|tablet|desktop` and optionally `--preview <https-url>` to pair the source with the designer’s viewport and interactive preview. These fields participate in the sample revision. Reimport a revised sample using the same ID to make old evidence identifiable. A shared Make link uses Figma’s authenticated MCP resource flow when a token is available. A native binary snapshot or inaccessible preview remains a reference until exported source is supplied. A browser interaction supplies proof of the implemented animation. [Figma Make code export](https://help.figma.com/hc/en-us/articles/33649966245783-Edit-the-code-of-a-functional-prototype-or-web-app)

## Other CMS targets

Use `lattice target connect <name>` for guided enrollment. Contentstack enrolls the stack's region, environment UID and branch, with separate management and delivery credential references. Optimizely SaaS enrolls its application and environment with a management credential reference. The provider owns asset identity, locale and capability qualification. Run `lattice target test <name>` to inspect the current target. Synthetic tests cover matching an existing asset by digest, scope and locale and reading back its native revision.

For SitecoreAI add-only module registration, first run `lattice target plan-registration <name> <manifest>` and `lattice target check-registration <name> <manifest-digest>`. Enroll the approved module, manifest/plan digests, provisioner revision and principal in the private run input. `lattice run register <id>` uses worker credentials, checks the environment and reads native fields back. A resumed run reconciles an ambiguous creation before it may send another write. Other mutations require their own qualified capabilities.
