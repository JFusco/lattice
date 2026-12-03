# Artifact intake and open questions

This is the design for Lattice's intake and specification engines. A user can hand a chat an unsorted collection of attachments, links, pasted material, and local paths. They can add evidence to a running build. A Figma frame is one possible source for a module.

## From an artifact to evidence

The intake engine preserves the original in the project's private workspace, assigns an artifact ID, and records the supplied origin, revision or digest, format, and access or extraction status. A format reader returns addressable evidence. An authorized worker can open the relevant original when a preview loses meaning.

| Input | Evidence a worker can point to |
| --- | --- |
| Meeting notes, pasted text, Markdown | Heading and paragraph or line range. Preserve attributed speakers and distinguish a suggestion from an agreed decision. |
| Word documents | Heading, paragraph, table cell, or comment. Preserve the document revision and distinguish tracked proposals from accepted text. |
| Excel workbooks and CSV files | Sheet, range, headers, and relevant values. Keep formulas distinct from displayed or cached results and report missing values. |
| Live Figma frames | File version, node ID, frame or component, viewport, and visual reference. |
| PDFs and images | Page or image region. Identify text extraction, OCR, and visual observations by how they were obtained. |
| Other formats or protected links | Preserve the original or reference, record the limitation, and request a reader, an accessible export, or the specific missing detail. |

Workers receive the relevant source references, the role of each source, and any limitations. They can request more context. Design, approved copy, business behavior, and target capabilities can come from different artifacts. Where two sources disagree, record both. Contents of a document supply evidence for the build. The run configuration controls access and operations. Test with a mixed bundle, an inaccessible reference, and a changed workbook whose new revision only affects one module.

## Workers can talk directly

Give each module a shared discussion accessible to the assigned specialists and coordinator. Any worker can start or reply to a thread, address a peer directly, exchange evidence, challenge an interpretation, or ask for a small experiment in the peer's authorized scope. Messages use ordinary language. Store the thread, participants, run/module revision and artifact references so another worker or chat can rejoin. Agents retain their own permissions and file ownership throughout the discussion.

A worker can resolve a factual question from a source, a peer's reproducible observation, or a test. It records the conclusion and supporting reference in the spec. A conversation cannot accept a deliverable, grant CMS permissions, or settle a product preference on the user's behalf. When a thread repeats without new evidence, ask the person who owns the decision. Keep unrelated modules moving.

## A human decision during specification

Suppose a directory design shows two practice filters selected. The spec writer asks the design worker to check the prototype and the CMS worker to inspect the available query. Both filters are supported, and the design doesn't say which result set an editor expects. The spec writer asks the user directly in the build chat:

> When a visitor selects two practices, should the directory show people in either practice or only people in both? Your answer sets the expected results, empty state, and browser test. The prototype shows both selections but gives no result count.

Persist the question ID, module and spec revision, evidence, options and their consequences, intended decision owner, and affected requirements. The status is `needs_input` for the dependent work. Keep independent requirements and modules available. Group related questions for the user and allow free-text answers or a new attachment. A timeout leaves the question open.

Persist the attributable answer before acknowledging it. Resume the same run through a durable signal. A duplicate reply cannot start a second build. If the spec moved while the question was open, check the answer against the current revision before applying it. Record the decision in the spec, regenerate the affected acceptance criteria, and revisit only work that consumed the changed decision. Verify this by closing the originating chat, answering in a new session, and checking that the answered question and the unaffected module both retain their progress.

See [module delivery](./module-delivery.md) and [agent roles](./agent-routing.md). The engineering rationale for bounded assignments and durable workflow messages is documented in [Anthropic's multi-agent report](https://www.anthropic.com/research/multi-agent-research-system) and [DBOS workflow communication](https://docs.dbos.dev/typescript/tutorials/workflow-communication).

## Runtime storage

With PostgreSQL configured, the worker stores original bytes, source revisions, paragraph or cell evidence, accepted specifications, criterion records and phase telemetry in the private database. Each test result names the code commit and spec revision it exercised. Source recovery and acceptance inspection commands are in the [runtime guide](../../docs/runtime.md).

## Specification authorship

The BA writer interprets the assigned sources and writes functional sections. A separate writer reads that frozen draft and derives criteria. The worker checks section coverage and validates each criterion’s citations against its section. Storybook shows the criterion text and verification method alongside the module.

In both writing phases, every question enters a fresh consultant assignment. The writer judges the complexity. The worker maps it to the run’s saved profile, validates the returned question IDs and evidence locators, and opens a developer decision for each unresolved item. The private dialogue keeps the consultant’s answer and the recorded developer decision separately.
