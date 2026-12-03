import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { availableMoves, movePlacement, validateLayout } from './layout';
import type { LayoutInventory, Placement, Move, Slot } from './layout';
import { findDropTarget, setDragPreview } from './layoutDrag';
import type { DropTarget } from './layoutDrag';
import { useReview } from './useReview';
import './arrange.css';

export interface TemplateBindings {
  inventory: LayoutInventory;
  PageFrame: ComponentType<{ title?: string; renderSlot: (id: string) => ReactNode }>;
  SlotFrame?: ComponentType<{ slot: Slot; children: ReactNode }>;
  placementName?: (placement: Placement) => string;
  renderPlacement: (
    placement: Placement,
    renderSlot: (id: string) => ReactNode,
    childSlots: string[],
  ) => ReactNode;
}
function DefaultSlot({ slot, children }: { slot: Slot; children: ReactNode }) {
  return (
    <div data-slot={slot.id} data-axis={slot.axis} className="layout-slot">
      {children}
    </div>
  );
}
export function ArrangeLayout({
  inventory: preview,
  PageFrame,
  SlotFrame = DefaultSlot,
  placementName = (p) => p.uid,
  renderPlacement,
}: TemplateBindings) {
  const review = useReview(preview);
  const { draft, inventory, busy } = review;
  const [arranging, setArranging] = useState(false);
  const [drag, setDrag] = useState('');
  const [dropTarget, setDropTarget] = useState<DropTarget>();
  const [choice, setChoice] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [revision, setRevision] = useState('');
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const focus = useRef('');
  const orders = useMemo(() => validateLayout(inventory, draft), [inventory, draft]);
  const moves = useMemo(
    () => new Map(inventory.placements.map((p) => [p.uid, availableMoves(inventory, draft, p.uid)])),
    [inventory, draft],
  );
  const name = (uid: string) => placementName(inventory.placements.find((p) => p.uid === uid)!);
  const label = (id: string) => inventory.slots.find((slot) => slot.id === id)!.label;
  useEffect(() => {
    if (focus.current) {
      handles.current.get(focus.current)?.focus();
      focus.current = '';
    }
  }, [draft, choice]);
  // The dropdown must never name a revision other than the one delivery would select.
  useEffect(() => setRevision(''), [review.savedRevision]);

  function endDrag() {
    setDrag('');
    setDropTarget(undefined);
  }

  function apply(move: Move) {
    // A pending save or reopen owns the draft; a move now would be labelled with the wrong revision.
    if (busy) return;
    const next = movePlacement(inventory, draft, move.uid, move.toSlotId, move.position);
    review.edit(next);
    endDrag();
    setChoice('');
    focus.current = move.uid;
    setAnnouncement(
      'Moved ' + name(move.uid) + ' to ' + label(move.toSlotId) + ', position ' + (move.position + 1) + '.',
    );
  }
  function renderSlot(id: string): ReactNode {
    const order = orders.get(id);
    if (!order) return null;
    const slot = inventory.slots.find((s) => s.id === id)!;
    const destinations = moves.get(drag)?.filter((move) => move.toSlotId === id) ?? [];
    const showEmptyTarget =
      arranging && !order.length &&
      Array.from(moves.values()).some((options) => options.some((move) => move.toSlotId === id));
    const active = dropTarget?.move.toSlotId === id ? dropTarget : undefined;
    const placements = (
      <SlotFrame slot={slot}>
        {order.map((uid) => {
          const placement = inventory.placements.find((p) => p.uid === uid)!;
          const options = moves.get(uid)!;
          return (
            <div
              key={uid}
              className="layout-placement"
              data-uid={uid}
              data-dragging={drag === uid || undefined}
              data-drop-edge={active?.anchor === uid ? active.edge : undefined}
              data-datasource={placement.datasourceId}
              data-parameters={JSON.stringify(placement.parameters)}
            >
              {arranging && options.length > 0 && (
                <button
                  type="button"
                  className="layout-handle"
                  aria-label={'Move ' + name(uid)}
                  aria-expanded={choice === uid}
                  disabled={busy}
                  draggable={!busy}
                  ref={(node) => {
                    if (node) handles.current.set(uid, node);
                    else handles.current.delete(uid);
                  }}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', uid);
                    setDragPreview(event, name(uid));
                    setDrag(uid);
                  }}
                  onDragEnd={endDrag}
                  onClick={() => setChoice(choice === uid ? '' : uid)}
                >
                  Move…
                </button>
              )}
              {choice === uid && (
                <form
                  className="layout-move"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const index = Number(new FormData(event.currentTarget).get('destination'));
                    apply(options[index]);
                  }}
                >
                  <label>
                    Destination{' '}
                    <select aria-label="Destination" autoFocus name="destination">
                      {options.map((move, n) => (
                        <option key={n} value={n}>
                          {label(move.toSlotId)} · position {move.position + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" disabled={busy}>
                    Move here
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      focus.current = uid;
                      setChoice('');
                    }}
                  >
                    Cancel
                  </button>
                </form>
              )}
              {renderPlacement(
                placement,
                renderSlot,
                inventory.slots.filter((s) => s.parentUid === uid).map((s) => s.id),
              )}
            </div>
          );
        })}
        {showEmptyTarget && (
          <div className="layout-empty-drop" data-drop-active={Boolean(active)}>
            Drop in {slot.label}
          </div>
        )}
      </SlotFrame>
    );
    return (
      <div
        className="layout-drop-slot"
        data-layout-drop-slot={id}
        onDragOver={(event) => {
          if (!drag || busy) return;
          event.stopPropagation();
          const next = findDropTarget(event, slot, order, destinations);
          if (next) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          }
          setDropTarget((current) =>
            current?.move.toSlotId === next?.move.toSlotId &&
            current?.move.position === next?.move.position &&
            current?.anchor === next?.anchor &&
            current?.edge === next?.edge
              ? current
              : next,
          );
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
            setDropTarget((current) => (current?.move.toSlotId === id ? undefined : current));
        }}
        onDrop={(event) => {
          if (!drag || busy) return;
          event.stopPropagation();
          const next = findDropTarget(event, slot, order, destinations);
          if (!next || event.dataTransfer.getData('text/plain') !== next.move.uid) return;
          event.preventDefault();
          apply(next.move);
        }}
      >
        {placements}
      </div>
    );
  }
  return (
    <>
      <section aria-label="Template controls" className="layout-controls">
        <button
          type="button"
          aria-pressed={arranging}
          onClick={() => {
            setArranging(!arranging);
            setChoice('');
          }}
        >
          Arrange layout
        </button>
        {arranging && (
          <>
            <button type="button" disabled={!review.session || busy} onClick={review.save}>
              Save draft
            </button>
            {review.session?.revisions.length ? (
              <>
                <label>
                  Revision{' '}
                  <select
                    aria-label="Revision"
                    value={revision || review.savedRevision || ''}
                    onChange={(event) => setRevision(event.target.value)}
                  >
                    <option value="">Choose revision</option>
                    {review.session.revisions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={busy || !(revision || review.savedRevision)}
                  onClick={() => review.reopen(Number(revision || review.savedRevision))}
                >
                  Open revision
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !review.savedRevision ||
                    (Boolean(revision) && Number(revision) !== review.savedRevision)
                  }
                  onClick={review.select}
                >
                  Select for delivery
                </button>
              </>
            ) : null}
            <output aria-live="polite">
              {review.savedRevision ? 'Saved · revision ' + review.savedRevision : 'Unsaved'}
              {review.notice && ' · ' + review.notice}
            </output>
          </>
        )}
      </section>
      <div className="layout-sr-only" role="status">
        {announcement}
      </div>
      <PageFrame title={inventory.pageTitle} renderSlot={renderSlot} />
    </>
  );
}
