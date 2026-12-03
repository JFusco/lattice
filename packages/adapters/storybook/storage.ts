import { createHash } from 'node:crypto';
import { reviewTransaction } from './review-records.ts';
import type { ReviewRecords } from './review-records.ts';
import { initialDraft, validateLayout } from '../../engines/composition/index.ts';
import type { LayoutInventory, LayoutDraft } from '../../engines/composition/index.ts';
import { layoutDraftSchema } from '../../contracts/layout/schema.ts';
import { compileContract } from '../../contracts/validate.ts';

export interface ReviewBuild {
  runId: string;
  target: string;
  buildId: string;
  commit: string;
  storybookDir: string;
}
export interface DraftReceipt {
  id: string;
  revision: number;
  digest: string;
  baseRevision: string;
  runId: string;
  buildId: string;
  commit: string;
  target: string;
}
export interface SavedLayout {
  receipt: DraftReceipt;
  draft: LayoutDraft;
}

const checkDraft = compileContract(layoutDraftSchema);

function record(build: ReviewBuild) {
  return { runId: build.runId, target: build.target, buildId: build.buildId, commit: build.commit };
}
function matches(a: ReturnType<typeof record>, b: ReturnType<typeof record>) {
  return a.runId === b.runId && a.target === b.target && a.buildId === b.buildId && a.commit === b.commit;
}
function requireEnrollment(build: ReviewBuild, inventory: LayoutInventory) {
  if (!build.commit || build.target !== inventory.target)
    throw Error('Build does not match enrolled target');
}
function activeBuild(build: ReviewBuild, inventory: LayoutInventory) {
  return { ...record(build), layout: initialDraft(inventory) };
}
async function requireActive(db: ReviewRecords, build: ReviewBuild, inventory: LayoutInventory) {
  requireEnrollment(build, inventory);
  const active = await db.get<ReturnType<typeof activeBuild>>('active');
  if (!matches(active, build)) throw Error('The reviewed build or enrolled target has changed');
  let bound = active.layout;
  // Older private receipts already contain the exact layout identity.
  if (!bound) {
    const [revision] = await db.revisions();
    if (!revision) throw Error('Re-enroll the reviewed build to bind its layout');
    bound = (await db.get<SavedLayout>(build.buildId + '/revision-' + revision)).draft;
  }
  validateLayout(inventory, { ...bound, moves: [] });
}
export function prepareReview(directory: string, build: ReviewBuild, inventory: LayoutInventory) {
  return reviewTransaction(directory, build, async (db) => {
    requireEnrollment(build, inventory);
    await db.add('active', activeBuild(build, inventory));
    await requireActive(db, build, inventory);
  });
}
/** Invoked by the worker when a reviewed replacement becomes active. */
export function activateReviewedBuild(directory: string, build: ReviewBuild, inventory: LayoutInventory) {
  return reviewTransaction(directory, build, async (db) => {
    requireEnrollment(build, inventory);
    await db.replace('active', activeBuild(build, inventory));
  });
}
export function requireCurrentBuild(directory: string, build: ReviewBuild, inventory: LayoutInventory) {
  return reviewTransaction(directory, build, (db) => requireActive(db, build, inventory));
}
export function listDrafts(directory: string, build: ReviewBuild) {
  return reviewTransaction(directory, build, (db) => db.revisions());
}

// JSONB preserves values but may reorder object keys.
function digest(draft: LayoutDraft) {
  const normalized = JSON.stringify(draft, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
  return createHash('sha256').update(normalized).digest('hex');
}
function draftId(build: ReviewBuild) {
  return 'layout-' + build.buildId;
}
export function saveLayout(
  directory: string,
  build: ReviewBuild,
  inventory: LayoutInventory,
  draft: LayoutDraft,
  previousRevision: number,
): Promise<SavedLayout> {
  return reviewTransaction(directory, build, async (db) => {
    await requireActive(db, build, inventory);
    if (!checkDraft(draft)) throw Error('Invalid layout draft: ' + JSON.stringify(checkDraft.errors));
    validateLayout(inventory, draft);
    const latest = (await db.revisions()).at(-1) ?? 0;
    const conflict = 'A newer draft exists. Reopen it before saving.';
    if (previousRevision !== latest) throw Error(conflict);
    const revision = latest + 1;
    const receipt = {
      ...record(build),
      id: draftId(build),
      revision,
      digest: digest(draft),
      baseRevision: draft.baseRevision,
    };
    const saved = { receipt, draft };
    if (!(await db.add(build.buildId + '/revision-' + revision, saved))) throw Error(conflict);
    return saved;
  });
}
async function verifiedRevision(
  db: ReviewRecords,
  build: ReviewBuild,
  inventory: LayoutInventory,
  id: string,
  revision: number,
): Promise<SavedLayout> {
  await requireActive(db, build, inventory);
  if (id !== draftId(build) || !Number.isSafeInteger(revision) || revision < 1)
    throw Error('Unknown draft revision');
  const saved: SavedLayout = await db.get(build.buildId + '/revision-' + revision);
  if (
    !matches(saved.receipt, build) ||
    saved.receipt.id !== id ||
    saved.receipt.revision !== revision ||
    saved.receipt.digest !== digest(saved.draft) ||
    saved.receipt.baseRevision !== inventory.baseRevision ||
    !checkDraft(saved.draft)
  )
    throw Error('Draft receipt does not match the reviewed build or layout');
  validateLayout(inventory, saved.draft);
  return saved;
}
export function readLayout(
  directory: string,
  build: ReviewBuild,
  inventory: LayoutInventory,
  id: string,
  revision: number,
) {
  return reviewTransaction(directory, build, (db) => verifiedRevision(db, build, inventory, id, revision));
}
export function selectLayout(
  directory: string,
  build: ReviewBuild,
  inventory: LayoutInventory,
  id: string,
  revision: number,
) {
  return reviewTransaction(directory, build, async (db) => {
    const { receipt } = await verifiedRevision(db, build, inventory, id, revision);
    await db.replace(build.buildId + '/selected', receipt);
    return receipt;
  });
}
export function readSelectedLayout(
  directory: string,
  build: ReviewBuild,
  inventory: LayoutInventory,
): Promise<SavedLayout> {
  return reviewTransaction(directory, build, async (db) => {
    await requireActive(db, build, inventory);
    const receipt: DraftReceipt = await db.get(build.buildId + '/selected');
    const saved = await verifiedRevision(db, build, inventory, receipt.id, receipt.revision);
    if (saved.receipt.digest !== receipt.digest || !matches(receipt, build))
      throw Error('Selected receipt changed');
    return saved;
  });
}
export async function getLayoutSelection(
  directory: string,
  build: ReviewBuild,
  inventory: LayoutInventory,
) {
  try {
    return await readSelectedLayout(directory, build, inventory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
