# Graph Report - lattice  (2026-12-03)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 594 nodes · 1924 edges · 14 communities (12 shown, 2 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 74 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4db26539`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13

## God Nodes (most connected - your core abstractions)
1. `runDirectory()` - 38 edges
2. `digest()` - 33 edges
3. `privateRoot()` - 26 edges
4. `SyntheticCms` - 24 edges
5. `safeId()` - 24 edges
6. `RecordStore` - 21 edges
7. `runSyntheticDelivery()` - 21 edges
8. `database()` - 21 edges
9. `createLayoutReviewServer()` - 17 edges
10. `validateLayout()` - 17 edges

## Surprising Connections (you probably didn't know these)
- `approvedScope()` --calls--> `privateDirectory()`  [EXTRACTED]
  apps/worker/approval.ts → packages/contracts/private.ts
- `sources()` --calls--> `listArtifacts()`  [EXTRACTED]
  apps/worker/assigned-agent.ts → packages/engines/intake/index.ts
- `runCommands()` --calls--> `importArtifact()`  [EXTRACTED]
  apps/worker/run-commands.ts → packages/engines/intake/index.ts
- `requestAssetOperation()` --calls--> `safeId()`  [EXTRACTED]
  apps/worker/runtime.ts → packages/contracts/private.ts
- `requestRegistrationCheck()` --calls--> `safeId()`  [EXTRACTED]
  apps/worker/runtime.ts → packages/contracts/private.ts

## Import Cycles
- None detected.

## Communities (14 total, 2 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (113): approvedScope(), scopePreview(), coordinatorWorkflow, dispatch(), invoke(), Outcome, refs(), sources() (+105 more)

### Community 1 - "Community 1"
Cohesion: 0.08
Nodes (35): RecordStore, Target, AcceptedHook, checkDefinition(), clone(), Datasource, Definition, displayInventory() (+27 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (52): blobSha(), frontendSkills(), exec, Request, reviewCandidate(), reviewRevision, authoringSources, buildStorybookWithSpecification() (+44 more)

### Community 3 - "Community 3"
Cohesion: 0.07
Nodes (38): [domain, ...args], extractDocument(), Node, readWord(), visit(), readFigma(), visit(), allowed() (+30 more)

### Community 4 - "Community 4"
Cohesion: 0.09
Nodes (45): isCode(), readJson(), ReviewRecords, reviewTransaction(), writeJson(), activateReviewedBuild(), activeBuild(), checkDraft (+37 more)

### Community 5 - "Community 5"
Cohesion: 0.06
Nodes (28): syntheticTarget(), runBrowserDelivery(), app, directory, next, require, server, bin() (+20 more)

### Community 6 - "Community 6"
Cohesion: 0.14
Nodes (23): directory(), freezeAsset(), immutable(), runAssetOperation(), CmsRegistry, commonFields, builtinProviders, checkConnectionRegistration() (+15 more)

### Community 7 - "Community 7"
Cohesion: 0.13
Nodes (27): RegistrationGrant, checkRegistration(), execute(), helper(), planRegistration(), applyDefinition(), submit(), Definition (+19 more)

### Community 8 - "Community 8"
Cohesion: 0.19
Nodes (18): contentstack, regions, Stack, providerRead(), Optimizely, Connection, inspectReport(), probe() (+10 more)

### Community 9 - "Community 9"
Cohesion: 0.17
Nodes (8): AssetAccess, AssetSource, DeliveryEvidence, DeliveryOptions, Inspection, NativeAsset, TargetCheck, syntheticAssets

### Community 10 - "Community 10"
Cohesion: 0.25
Nodes (8): optimizelySaas, WorkerAccess, fields, sitecore, synthetic, AccessRole, roles, targetFields

### Community 12 - "Community 12"
Cohesion: 0.29
Nodes (6): lattice.artifact_versions, lattice.check_evidence, lattice.criteria, lattice.documents, lattice.events, lattice.specifications

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `runDirectory()` connect `Community 0` to `Community 1`, `Community 2`, `Community 3`, `Community 5`, `Community 6`, `Community 7`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.05239651416122004 - nodes in this community are weakly interconnected._
- **Why does `safeId()` connect `Community 6` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 7`, `Community 9`, `Community 10`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.07723855092276145 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.05701592002961866 - nodes in this community are weakly interconnected._
- **Should `Community 3` be split into smaller, more focused modules?**
  _Cohesion score 0.06775956284153005 - nodes in this community are weakly interconnected._
- **Should `Community 4` be split into smaller, more focused modules?**
  _Cohesion score 0.09013914095583787 - nodes in this community are weakly interconnected._