# Graph Report - lattice  (2026-12-03)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 590 nodes · 1919 edges · 16 communities (14 shown, 2 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 74 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `293715d4`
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
- Community 14
- Community 15

## God Nodes (most connected - your core abstractions)
1. `runDirectory()` - 38 edges
2. `digest()` - 33 edges
3. `privateRoot()` - 26 edges
4. `SyntheticCms` - 24 edges
5. `safeId()` - 24 edges
6. `RecordStore` - 21 edges
7. `database()` - 21 edges
8. `runSyntheticDelivery()` - 21 edges
9. `createLayoutReviewServer()` - 17 edges
10. `validateLayout()` - 17 edges

## Surprising Connections (you probably didn't know these)
- `ReviewedBuild` --calls--> `runDirectory()`  [EXTRACTED]
  apps/worker/build.ts → packages/contracts/private.ts
- `sources()` --calls--> `listArtifacts()`  [EXTRACTED]
  apps/worker/assigned-agent.ts → packages/engines/intake/index.ts
- `buildReviewedStarter()` --calls--> `runDirectory()`  [EXTRACTED]
  apps/worker/build.ts → packages/contracts/private.ts
- `buildReviewedStarter()` --calls--> `storeDocument()`  [EXTRACTED]
  apps/worker/build.ts → packages/orchestration/documents.ts
- `buildReviewedStarter()` --calls--> `writeImmutable()`  [EXTRACTED]
  apps/worker/build.ts → packages/orchestration/run.ts

## Import Cycles
- None detected.

## Communities (16 total, 2 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.08
Nodes (69): coordinatorWorkflow, dispatch(), invoke(), Outcome, refs(), sources(), buildReviewedStarter(), CandidateReview (+61 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (48): syntheticTarget(), store(), syntheticAssets, AcceptedHook, Datasource, Definition, displayInventory(), Operation (+40 more)

### Community 2 - "Community 2"
Cohesion: 0.09
Nodes (47): Page, isCode(), readJson(), ReviewRecords, reviewTransaction(), writeJson(), activateReviewedBuild(), activeBuild() (+39 more)

### Community 3 - "Community 3"
Cohesion: 0.06
Nodes (42): app, directory, next, require, server, compileContract(), validator, listArtifacts() (+34 more)

### Community 4 - "Community 4"
Cohesion: 0.07
Nodes (37): extractDocument(), Node, readWord(), visit(), readFigma(), visit(), allowed(), folderArchive() (+29 more)

### Community 5 - "Community 5"
Cohesion: 0.11
Nodes (45): approvedScope(), scopePreview(), ReviewedBuild, reviewedBuild(), operate(), servers, workerOperation, DecisionResponse (+37 more)

### Community 6 - "Community 6"
Cohesion: 0.14
Nodes (8): RecordStore, checkDefinition(), clone(), SyntheticCms, syntheticAccess(), SyntheticHosts, Delivery, runSyntheticDelivery()

### Community 7 - "Community 7"
Cohesion: 0.14
Nodes (25): RegistrationGrant, checkRegistration(), execute(), helper(), planRegistration(), applyDefinition(), submit(), Definition (+17 more)

### Community 8 - "Community 8"
Cohesion: 0.17
Nodes (18): CmsRegistry, commonFields, builtinProviders, checkConnectionRegistration(), connectionAdapter(), deliverPage(), inspectConnection(), planConnectionRegistration() (+10 more)

### Community 9 - "Community 9"
Cohesion: 0.18
Nodes (18): contentstack, regions, Stack, providerRead(), Optimizely, optimizelySaas, Connection, inspectReport() (+10 more)

### Community 10 - "Community 10"
Cohesion: 0.15
Nodes (14): [domain, ...args], engine, ensurePrivate(), generateStorybookIntegration(), generateSyntheticStarter(), inside(), repository, source (+6 more)

### Community 11 - "Community 11"
Cohesion: 0.16
Nodes (11): directory(), freezeAsset(), immutable(), runAssetOperation(), AssetAccess, AssetSource, DeliveryEvidence, DeliveryOptions (+3 more)

### Community 12 - "Community 12"
Cohesion: 0.23
Nodes (9): WorkerAccess, fields, sitecore, synthetic, AccessRole, roles, Target, targetFields (+1 more)

### Community 14 - "Community 14"
Cohesion: 0.29
Nodes (6): lattice.artifact_versions, lattice.check_evidence, lattice.criteria, lattice.documents, lattice.events, lattice.specifications

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `runDirectory()` connect `Community 1` to `Community 0`, `Community 3`, `Community 4`, `Community 5`, `Community 6`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.07618187292984041 - nodes in this community are weakly interconnected._
- **Why does `safeId()` connect `Community 5` to `Community 1`, `Community 2`, `Community 4`, `Community 7`, `Community 8`, `Community 11`, `Community 12`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.06413730803974707 - nodes in this community are weakly interconnected._
- **Why does `SyntheticCms` connect `Community 6` to `Community 1`, `Community 12`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.08524590163934426 - nodes in this community are weakly interconnected._
- **Should `Community 3` be split into smaller, more focused modules?**
  _Cohesion score 0.061016949152542375 - nodes in this community are weakly interconnected._